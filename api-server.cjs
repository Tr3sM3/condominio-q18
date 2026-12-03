const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const path = require("path");

const { initializeApp, cert, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");

// Em produção (Render), guardar o JSON da conta de serviço em
// Environment > FIREBASE_SERVICE_ACCOUNT. Nunca publicar a chave no GitHub.
function obterCredenciaisFirebase() {
    const credenciaisEnv = process.env.FIREBASE_SERVICE_ACCOUNT;

    if (credenciaisEnv) {
        try {
            return JSON.parse(credenciaisEnv);
        } catch (erro) {
            console.error("FIREBASE_SERVICE_ACCOUNT não contém JSON válido.");
            throw new Error("Configuração das credenciais Firebase inválida.");
        }
    }

    // Fallback apenas para desenvolvimento local.
    const ficheiroLocal = path.join(__dirname, "serviceAccountKey.json");
    try {
        return require(ficheiroLocal);
    } catch (erro) {
        console.error("Credenciais Firebase não encontradas.");
        throw new Error("Define FIREBASE_SERVICE_ACCOUNT no Render ou disponibiliza serviceAccountKey.json localmente.");
    }
}

const serviceAccount = obterCredenciaisFirebase();
const firebaseApp = getApps().length
    ? getApps()[0]
    : initializeApp({ credential: cert(serviceAccount) });

const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

const app = express();

const origensPermitidas = new Set([
    "https://condoq18.web.app",
    "https://condoq18.firebaseapp.com",
    "http://localhost:5173",
    "http://127.0.0.1:5173"
]);

app.use(cors({
    origin(origem, callback) {
        // Permite chamadas sem Origin (ex.: health checks e ferramentas locais).
        if (!origem || origensPermitidas.has(origem)) return callback(null, true);
        return callback(new Error("Origem não autorizada pelo CORS."));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));
app.use(express.json({ limit: "1mb" }));

const PORT = process.env.PORT || 3000;
const HOST = "0.0.0.0";

const TOTAL_APARTAMENTOS = 44;

const APARTAMENTOS_Q18 = [
    "01", "02", "03", "04",
    "11", "12", "13", "14",
    "21", "22", "23", "24",
    "31", "32", "33", "34",
    "41", "42", "43", "44",
    "51", "52", "53", "54",
    "61", "62", "63", "64",
    "71", "72", "73", "74",
    "81", "82", "83", "84",
    "91", "92", "93", "94",
    "101", "102", "103", "104"
];
const QUOTA_MENSAL = 12000;
const DIA_VENCIMENTO_QUOTA = 15;
const PRIMEIRO_PERIODO = "2027-01";
const SUPER_ADMIN_UID = "hPgmdVDXJubddcRba5TriDhTfd22";
const ROLES = ["super_admin", "admin", "resident"];

// ======================================================
// FUNÇÕES AUXILIARES
// ======================================================

function respostaErro(res, status, mensagem) {
    return res.status(status).json({ sucesso: false, erro: mensagem });
}

function gerarEmail(apartamento) {
    return `apto-${apartamento.toLowerCase()}@condoq18.local`;
}

function normalizarApartamento(valor) {
    return String(valor || "").trim().toUpperCase().replace(/\s+/g, "");
}

const IDS_APARTAMENTOS_Q18 = new Set(
    APARTAMENTOS_Q18.map(numero => `Q18A${numero}`)
);

function apartamentoValido(valor) {
    return IDS_APARTAMENTOS_Q18.has(normalizarApartamento(valor));
}

function normalizarEmail(valor) {
    return String(valor || "").trim().toLowerCase();
}

function nomeValido(nome) {
    return typeof nome === "string" && nome.trim().length >= 3 && nome.trim().length <= 120;
}

function gerarPasswordTemporaria() {
    const caracteres = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
    let password = "";
    for (let i = 0; i < 14; i++) {
        password += caracteres[crypto.randomInt(0, caracteres.length)];
    }
    return password + "A1!";
}

function validarPassword(password) {
    return typeof password === "string" &&
        password.length >= 10 &&
        password.length <= 128 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password);
}

function periodoValido(periodo) {
    return typeof periodo === "string" &&
        /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo) &&
        periodo >= PRIMEIRO_PERIODO;
}

function obterDataVencimento(periodo) {
    const [ano, mes] = periodo.split("-").map(Number);
    return new Date(ano, mes - 1, DIA_VENCIMENTO_QUOTA, 23, 59, 59);
}

function dataISO(timestamp) {
    return timestamp?.toDate ? timestamp.toDate().toISOString() : null;
}

function normalizarReferencia(valor) {
    return String(valor || "").trim().replace(/\s+/g, "").toUpperCase();
}

function gerarIdReferencia(referencia) {
    return crypto.createHash("sha256").update(normalizarReferencia(referencia)).digest("hex");
}

function obterPeriodosDoAno(ano) {
    return Array.from({ length: 12 }, (_, i) =>
        `${ano}-${String(i + 1).padStart(2, "0")}`
    );
}

function obterEstadoQuota(valor, valorPago) {
    const saldo = Math.max(0, valor - valorPago);
    if (saldo === 0) return "paga";
    if (valorPago > 0) return "parcialmente_paga";
    return "pendente";
}

function erroConhecido(res, erro, mapa, mensagemPadrao) {
    const item = mapa[erro.message];
    if (item) return respostaErro(res, item[0], item[1]);
    return respostaErro(res, 500, mensagemPadrao);
}

// ======================================================
// AUTENTICAÇÃO E PERMISSÕES
// ======================================================

async function obterToken(req) {
    const authorization = req.headers.authorization || "";
    if (!authorization.startsWith("Bearer ")) throw new Error("Sessão não autenticada.");
    return auth.verifyIdToken(authorization.substring(7));
}

async function verificarConta(req, res, next) {
    try {
        const decoded = await obterToken(req);
        const utilizador = await auth.getUser(decoded.uid);
        if (utilizador.disabled) return respostaErro(res, 403, "Esta conta encontra-se desactivada.");

        const role = utilizador.customClaims?.role;
        if (!ROLES.includes(role)) return respostaErro(res, 403, "Perfil de utilizador inválido.");

        req.uid = decoded.uid;
        req.role = role;
        req.decoded = decoded;
        req.utilizadorAuth = utilizador;
        next();
    } catch (erro) {
        console.error("Erro de autenticação:", erro.message);
        return respostaErro(res, 401, "Sessão inválida ou expirada.");
    }
}

function verificarAdministrador(req, res, next) {
    if (!["super_admin", "admin"].includes(req.role)) {
        return respostaErro(res, 403, "Não tens permissões de administrador.");
    }
    next();
}

function verificarSuperAdministrador(req, res, next) {
    if (req.role !== "super_admin" || req.uid !== SUPER_ADMIN_UID) {
        return respostaErro(res, 403, "Apenas o Super Admin pode executar esta operação.");
    }
    next();
}

async function verificarContaComAlteracaoPendente(req, res, next) {
    try {
        const snapshot = await db.collection("utilizadores").doc(req.uid).get();
        const pendenteAuth = req.utilizadorAuth.customClaims?.mustChangePassword === true;
        const pendenteFirestore = snapshot.exists && snapshot.data().deveAlterarPassword === true;

        if (pendenteAuth || pendenteFirestore) {
            return respostaErro(res, 403, "Deves alterar a palavra-passe antes de continuar.");
        }
        next();
    } catch (erro) {
        console.error(erro);
        return respostaErro(res, 500, "Não foi possível validar o estado da conta.");
    }
}

async function registarAtividade({
    uid, nome, role, acao, descricao, alvoUid = null, apartamento = null
}) {
    try {
        await db.collection("registos_actividade").add({
            uid, nome: nome || "Utilizador", role: role || "desconhecido",
            acao, descricao, alvoUid, apartamento,
            criadoEm: FieldValue.serverTimestamp()
        });
    } catch (erro) {
        console.error("Erro ao registar actividade:", erro.message);
    }
}

// ======================================================
// ESTADO DA CONTA
// ======================================================

app.get("/api/estado", verificarConta, async (req, res) => {
    try {
        const snapshot = await db.collection("utilizadores").doc(req.uid).get();
        const perfil = snapshot.exists ? snapshot.data() : {};
        return res.json({
            sucesso: true,
            uid: req.uid,
            role: req.role,
            activo: !req.utilizadorAuth.disabled,
            deveAlterarPassword:
                req.utilizadorAuth.customClaims?.mustChangePassword === true ||
                perfil.deveAlterarPassword === true
        });
    } catch (erro) {
        console.error(erro);
        return respostaErro(res, 500, "Erro ao consultar o estado da conta.");
    }
});

// ======================================================
// MORADORES
// ======================================================

app.post("/api/moradores", verificarConta, verificarAdministrador, verificarContaComAlteracaoPendente, async (req, res) => {
    let novoUid = null;
    try {
        const nome = String(req.body.nome || "").trim();
        const apartamento = normalizarApartamento(req.body.apartamento);

        if (!nomeValido(nome)) return respostaErro(res, 400, "Introduz um nome válido.");
        if (!apartamentoValido(apartamento)) return respostaErro(res, 400, "Número de apartamento inválido.");

        const apartamentoRef = db.collection("apartamentos").doc(apartamento);
        const apartamentoSnapshot = await apartamentoRef.get();
        if (!apartamentoSnapshot.exists) return respostaErro(res, 404, "Apartamento não encontrado.");

        const dadosApartamento = apartamentoSnapshot.data();
        if (dadosApartamento.estado === "ocupado" || dadosApartamento.moradorUid) {
            return respostaErro(res, 409, "Este apartamento já possui um morador.");
        }

        const email = gerarEmail(apartamento);
        const existente = await auth.getUserByEmail(email).catch(() => null);
        if (existente) return respostaErro(res, 409, "Já existe uma conta para este apartamento.");

        const password = gerarPasswordTemporaria();
        const utilizador = await auth.createUser({ email, password, displayName: nome, disabled: false });
        novoUid = utilizador.uid;

        await auth.setCustomUserClaims(novoUid, { role: "resident", mustChangePassword: true });

        const batch = db.batch();
        batch.set(db.collection("utilizadores").doc(novoUid), {
            uid: novoUid, nome, email, apartamento, role: "resident",
            activo: true, deveAlterarPassword: true, criadoPor: req.uid,
            criadoEm: FieldValue.serverTimestamp(), actualizadoEm: FieldValue.serverTimestamp()
        });
        batch.update(apartamentoRef, {
            estado: "ocupado", moradorUid: novoUid, moradorNome: nome,
            actualizadoEm: FieldValue.serverTimestamp()
        });
        await batch.commit();

        await registarAtividade({
            uid: req.uid, nome: req.utilizadorAuth.displayName, role: req.role,
            acao: "CRIAR_MORADOR", descricao: `Foi criada uma conta para ${nome}.`,
            alvoUid: novoUid, apartamento
        });

        return res.status(201).json({
            sucesso: true, mensagem: "Morador criado com sucesso.",
            morador: { uid: novoUid, nome, email, apartamento },
            credenciais: { identificador: apartamento, password }
        });
    } catch (erro) {
        console.error("Erro ao criar morador:", erro);
        if (novoUid) await auth.deleteUser(novoUid).catch(() => {});
        return respostaErro(res, 500, "Não foi possível criar o morador.");
    }
});

app.get("/api/moradores", verificarConta, verificarAdministrador, async (req, res) => {
    try {
        const snapshot = await db.collection("utilizadores").where("role", "==", "resident").get();
        const moradores = snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data() }));
        return res.json({ sucesso: true, total: moradores.length, moradores });
    } catch (erro) {
        console.error(erro);
        return respostaErro(res, 500, "Erro ao consultar moradores.");
    }
});

app.post("/api/moradores/:uid/redefinir-password", verificarConta, verificarAdministrador, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        const uid = req.params.uid;
        const utilizador = await auth.getUser(uid);
        if (utilizador.customClaims?.role !== "resident") {
            return respostaErro(res, 400, "A conta seleccionada não é de um morador.");
        }

        const password = gerarPasswordTemporaria();
        await auth.updateUser(uid, { password });
        await auth.setCustomUserClaims(uid, {
            ...(utilizador.customClaims || {}), role: "resident", mustChangePassword: true
        });
        await db.collection("utilizadores").doc(uid).set({
            deveAlterarPassword: true, actualizadoEm: FieldValue.serverTimestamp()
        }, { merge: true });

        await registarAtividade({
            uid: req.uid, nome: req.utilizadorAuth.displayName, role: req.role,
            acao: "REDEFINIR_PASSWORD_MORADOR",
            descricao: "Palavra-passe de morador redefinida.", alvoUid: uid
        });
        return res.json({ sucesso: true, mensagem: "Palavra-passe redefinida.", passwordTemporaria: password });
    } catch (erro) {
        console.error(erro);
        return respostaErro(res, 500, "Não foi possível redefinir a palavra-passe.");
    }
});

app.patch("/api/moradores/:uid/estado", verificarConta, verificarAdministrador, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        const uid = req.params.uid;
        const activo = req.body.activo;
        if (typeof activo !== "boolean") return respostaErro(res, 400, "Estado inválido.");

        const utilizador = await auth.getUser(uid);
        if (utilizador.customClaims?.role !== "resident") {
            return respostaErro(res, 400, "A conta não pertence a um morador.");
        }

        await auth.updateUser(uid, { disabled: !activo });
        await db.collection("utilizadores").doc(uid).set({
            activo, actualizadoEm: FieldValue.serverTimestamp()
        }, { merge: true });

        await registarAtividade({
            uid: req.uid, nome: req.utilizadorAuth.displayName, role: req.role,
            acao: activo ? "ACTIVAR_MORADOR" : "DESACTIVAR_MORADOR",
            descricao: `Estado do morador alterado para ${activo ? "activo" : "desactivado"}.`,
            alvoUid: uid
        });
        return res.json({ sucesso: true, mensagem: "Estado actualizado." });
    } catch (erro) {
        console.error(erro);
        return respostaErro(res, 500, "Não foi possível actualizar o estado.");
    }
});

app.delete("/api/moradores/:uid", verificarConta, verificarSuperAdministrador, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        const uid = req.params.uid;
        const utilizador = await auth.getUser(uid);
        if (utilizador.customClaims?.role !== "resident") {
            return respostaErro(res, 400, "Só é possível eliminar contas de moradores.");
        }

        const perfilRef = db.collection("utilizadores").doc(uid);
        const perfilSnapshot = await perfilRef.get();
        const perfil = perfilSnapshot.exists ? perfilSnapshot.data() : {};
        const apartamento = perfil.apartamento;
        const batch = db.batch();

        batch.delete(perfilRef);
        if (apartamento && apartamentoValido(apartamento)) {
            batch.set(db.collection("apartamentos").doc(apartamento), {
                estado: "disponivel", moradorUid: null, moradorNome: null,
                actualizadoEm: FieldValue.serverTimestamp()
            }, { merge: true });
        }
        await batch.commit();
        await auth.deleteUser(uid);

        await registarAtividade({
            uid: req.uid, nome: req.utilizadorAuth.displayName, role: req.role,
            acao: "ELIMINAR_MORADOR", descricao: "Conta de morador eliminada.",
            alvoUid: uid, apartamento
        });
        return res.json({ sucesso: true, mensagem: "Morador eliminado e apartamento libertado." });
    } catch (erro) {
        console.error(erro);
        return respostaErro(res, 500, "Não foi possível eliminar o morador.");
    }
});


// ======================================================
// ADMINISTRADORES
// ======================================================

// CRIAR ADMINISTRADOR
app.post(
    "/api/administradores",
    verificarConta,
    verificarSuperAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        let novoUid = null;

        try {
            const nome = String(req.body.nome || "").trim();
            const email = normalizarEmail(req.body.email);

            if (!nomeValido(nome)) {
                return respostaErro(res, 400, "Nome inválido.");
            }

            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return respostaErro(res, 400, "Email inválido.");
            }

            const existente = await auth.getUserByEmail(email).catch(() => null);

            if (existente) {
                return respostaErro(
                    res,
                    409,
                    "Este email já está associado a uma conta."
                );
            }

            const password = gerarPasswordTemporaria();

            const novoAdmin = await auth.createUser({
                email,
                password,
                displayName: nome,
                disabled: false
            });

            novoUid = novoAdmin.uid;

            await auth.setCustomUserClaims(novoUid, {
                role: "admin",
                mustChangePassword: true
            });

            await db.collection("utilizadores").doc(novoUid).set({
                uid: novoUid,
                nome,
                email,
                role: "admin",
                activo: true,
                ativo: true,
                deveAlterarPassword: true,
                criadoPor: req.uid,
                criadoEm: FieldValue.serverTimestamp(),
                actualizadoEm: FieldValue.serverTimestamp()
            });

            await registarAtividade({
                uid: req.uid,
                nome: req.utilizadorAuth.displayName,
                role: req.role,
                acao: "CRIAR_ADMINISTRADOR",
                descricao: `Administrador ${nome} criado.`,
                alvoUid: novoUid
            });

            return res.status(201).json({
                sucesso: true,
                mensagem: "Administrador criado com sucesso.",
                administrador: {
                    uid: novoUid,
                    nome,
                    email,
                    ativo: true,
                    activo: true,
                    deveAlterarPassword: true
                },
                email,
                palavraPasseTemporaria: password
            });

        } catch (erro) {
            console.error("Erro ao criar administrador:", erro);

            // Reverter a criação se ocorrer uma falha.
            if (novoUid) {
                await auth.deleteUser(novoUid).catch(err => {
                    console.error("Erro ao remover conta Auth:", err);
                });

                await db.collection("utilizadores")
                    .doc(novoUid)
                    .delete()
                    .catch(err => {
                        console.error("Erro ao remover perfil Firestore:", err);
                    });
            }

            return respostaErro(
                res,
                500,
                "Não foi possível criar o administrador."
            );
        }
    }
);


// LISTAR ADMINISTRADORES
app.get(
    "/api/administradores",
    verificarConta,
    verificarSuperAdministrador,
    async (req, res) => {
        try {
            const snapshot = await db.collection("utilizadores")
                .where("role", "==", "admin")
                .get();

            const administradores = await Promise.all(
                snapshot.docs.map(async documento => {
                    const dados = documento.data();
                    let utilizadorAuth = null;

                    try {
                        utilizadorAuth = await auth.getUser(documento.id);
                    } catch (erro) {
                        console.error(
                            "Conta Auth não encontrada:",
                            documento.id,
                            erro.message
                        );
                    }

                    const ativo = utilizadorAuth
                        ? !utilizadorAuth.disabled
                        : (dados.ativo ?? dados.activo) === true;

                    const deveAlterarPassword =
                        utilizadorAuth?.customClaims?.mustChangePassword === true ||
                        dados.deveAlterarPassword === true;

                    return {
                        uid: documento.id,
                        nome: dados.nome || utilizadorAuth?.displayName || "Sem nome",
                        email: dados.email || utilizadorAuth?.email || "",
                        ativo,
                        activo: ativo,
                        deveAlterarPassword
                    };
                })
            );

            return res.json({
                sucesso: true,
                total: administradores.length,
                administradores
            });

        } catch (erro) {
            console.error("Erro ao consultar administradores:", erro);

            return respostaErro(
                res,
                500,
                "Erro ao consultar administradores."
            );
        }
    }
);


// REDEFINIR PALAVRA-PASSE
app.post(
    "/api/administradores/:uid/redefinir-password",
    verificarConta,
    verificarSuperAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const uid = req.params.uid;

            if (uid === req.uid) {
                return respostaErro(
                    res,
                    400,
                    "Não podes redefinir a tua própria palavra-passe por esta função."
                );
            }

            const utilizador = await auth.getUser(uid);

            if (utilizador.customClaims?.role !== "admin") {
                return respostaErro(
                    res,
                    400,
                    "A conta seleccionada não é de um administrador."
                );
            }

            if (utilizador.disabled) {
                return respostaErro(res, 400, "A conta está desactivada.");
            }

            const password = gerarPasswordTemporaria();

            await auth.updateUser(uid, {
                password
            });

            await auth.setCustomUserClaims(uid, {
                ...(utilizador.customClaims || {}),
                role: "admin",
                mustChangePassword: true
            });

            await db.collection("utilizadores").doc(uid).set({
                deveAlterarPassword: true,
                actualizadoEm: FieldValue.serverTimestamp()
            }, { merge: true });

            await registarAtividade({
                uid: req.uid,
                nome: req.utilizadorAuth.displayName,
                role: req.role,
                acao: "REDEFINIR_PASSWORD_ADMIN",
                descricao: "Palavra-passe de administrador redefinida.",
                alvoUid: uid
            });

            return res.json({
                sucesso: true,
                mensagem: "Palavra-passe redefinida com sucesso.",
                palavraPasseTemporaria: password
            });

        } catch (erro) {
            console.error("Erro ao redefinir palavra-passe:", erro);

            return respostaErro(
                res,
                500,
                "Não foi possível redefinir a palavra-passe."
            );
        }
    }
);


// ACTIVAR / DESACTIVAR ADMINISTRADOR
app.patch(
    "/api/administradores/:uid/estado",
    verificarConta,
    verificarSuperAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const uid = req.params.uid;

            const ativo = typeof req.body.ativo === "boolean"
                ? req.body.ativo
                : req.body.activo;

            if (uid === req.uid) {
                return respostaErro(
                    res,
                    400,
                    "Não podes desactivar a tua própria conta."
                );
            }

            if (typeof ativo !== "boolean") {
                return respostaErro(res, 400, "Estado inválido.");
            }

            const utilizador = await auth.getUser(uid);

            if (utilizador.customClaims?.role !== "admin") {
                return respostaErro(
                    res,
                    400,
                    "A conta não pertence a um administrador."
                );
            }

            await auth.updateUser(uid, {
                disabled: !ativo
            });

            await db.collection("utilizadores").doc(uid).set({
                ativo,
                activo: ativo,
                actualizadoEm: FieldValue.serverTimestamp()
            }, { merge: true });

            await registarAtividade({
                uid: req.uid,
                nome: req.utilizadorAuth.displayName,
                role: req.role,
                acao: ativo ? "ACTIVAR_ADMIN" : "DESACTIVAR_ADMIN",
                descricao: `Estado do administrador alterado para ${ativo ? "activo" : "desactivado"}.`,
                alvoUid: uid
            });

            return res.json({
                sucesso: true,
                mensagem: `Conta ${ativo ? "activada" : "desactivada"} com sucesso.`
            });

        } catch (erro) {
            console.error("Erro ao alterar estado do administrador:", erro);

            return respostaErro(
                res,
                500,
                "Não foi possível actualizar o administrador."
            );
        }
    }
);

// ======================================================
// ALTERAR PALAVRA-PASSE
// ======================================================

app.post("/api/contas/alterar-password", verificarConta, async (req, res) => {
    try {
        const novaPassword = String(req.body.novaPassword || "");
        if (!validarPassword(novaPassword)) {
            return respostaErro(res, 400, "A palavra-passe deve ter pelo menos 10 caracteres, uma maiúscula, uma minúscula e um número.");
        }

        const uid = req.uid;
        const utilizador = await auth.getUser(uid);
        const role = utilizador.customClaims?.role;
        if (!ROLES.includes(role)) return respostaErro(res, 403, "Perfil não autorizado.");

        const perfilRef = db.collection("utilizadores").doc(uid);
        const perfilSnapshot = await perfilRef.get();
        if (!perfilSnapshot.exists) return respostaErro(res, 404, "Perfil de utilizador não encontrado.");

        await auth.updateUser(uid, { password: novaPassword });
        await auth.setCustomUserClaims(uid, {
            ...(utilizador.customClaims || {}), role, mustChangePassword: false
        });
        await perfilRef.update({
            deveAlterarPassword: false, actualizadoEm: FieldValue.serverTimestamp()
        });

        await registarAtividade({
            uid, nome: utilizador.displayName, role,
            acao: "ALTERAR_PASSWORD", descricao: "Palavra-passe alterada com sucesso."
        });
        return res.json({ sucesso: true, mensagem: "Palavra-passe alterada com sucesso." });
    } catch (erro) {
        console.error("Erro ao alterar password:", erro);
        return respostaErro(res, 500, "Não foi possível concluir a alteração da palavra-passe.");
    }
});

// ======================================================
// ACTIVIDADES
// ======================================================

app.get("/api/actividades", verificarConta, verificarSuperAdministrador, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        let limite = parseInt(req.query.limite, 10);
        if (!Number.isInteger(limite) || limite < 1) limite = 100;
        limite = Math.min(limite, 200);

        const snapshot = await db.collection("registos_actividade")
            .orderBy("criadoEm", "desc").limit(limite).get();

        const actividades = snapshot.docs.map(doc => {
            const d = doc.data();
            return {
                id: doc.id, uid: d.uid || null, nome: d.nome || "Utilizador",
                role: d.role || null, acao: d.acao || null, descricao: d.descricao || "",
                alvoUid: d.alvoUid || null, apartamento: d.apartamento || null,
                criadoEm: dataISO(d.criadoEm)
            };
        });
        return res.json({ sucesso: true, total: actividades.length, actividades });
    } catch (erro) {
        console.error(erro);
        return respostaErro(res, 500, "Não foi possível consultar o histórico.");
    }
});

// ======================================================
// QUOTAS
// ======================================================

app.get("/api/quotas/configuracao", verificarConta, verificarContaComAlteracaoPendente, async (req, res) => {
    return res.json({
        sucesso: true, totalApartamentos: TOTAL_APARTAMENTOS,
        quotaMensal: QUOTA_MENSAL, quotaAnual: QUOTA_MENSAL * 12,
        moeda: "AOA", diaVencimento: DIA_VENCIMENTO_QUOTA,
        primeiroPeriodo: PRIMEIRO_PERIODO
    });
});

app.post("/api/quotas/gerar", verificarConta, verificarAdministrador, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        const periodo = String(req.body.periodo || "").trim();
        if (!periodoValido(periodo)) {
            return respostaErro(res, 400, `O período deve ser igual ou posterior a ${PRIMEIRO_PERIODO}.`);
        }

        // Consultar exclusivamente os 44 apartamentos oficiais do Q18.
        // Documentos antigos ou extra no Firestore não interferem na geração.
        const referenciasApartamentos = APARTAMENTOS_Q18.map(numero =>
            db.collection("apartamentos").doc(`Q18A${numero}`)
        );

        const apartamentosSnapshot = await db.getAll(...referenciasApartamentos);
        const apartamentosEmFalta = apartamentosSnapshot
            .filter(documento => !documento.exists)
            .map((documento, indice) => referenciasApartamentos[indice].id);

        if (apartamentosEmFalta.length > 0) {
            return respostaErro(
                res,
                409,
                `Faltam ${apartamentosEmFalta.length} apartamentos no Firestore: ${apartamentosEmFalta.join(", ")}. Executa o seed-apartamentos.cjs.`
            );
        }

        const apartamentos = apartamentosSnapshot;
        const dataVencimento = Timestamp.fromDate(obterDataVencimento(periodo));
        let criadas = 0;
        let existentes = 0;

        for (let inicio = 0; inicio < apartamentos.length; inicio += 400) {
            const lote = apartamentos.slice(inicio, inicio + 400);
            const refs = lote.map(doc => db.collection("quotas").doc(`${doc.id}_${periodo}`));
            const snapshots = await db.getAll(...refs);
            const batch = db.batch();

            for (let i = 0; i < lote.length; i++) {
                const apartamentoDoc = lote[i];
                const apartamento = apartamentoDoc.id;
                if (!apartamentoValido(apartamento)) continue;

                if (snapshots[i].exists) {
                    existentes++;
                    continue;
                }

                const dadosApartamento = apartamentoDoc.data();
                batch.create(refs[i], {
                    apartamento,
                    moradorUid: dadosApartamento.moradorUid || null,
                    periodo,
                    valor: QUOTA_MENSAL,
                    valorPago: 0,
                    saldo: QUOTA_MENSAL,
                    moeda: "AOA",
                    estado: "pendente",
                    dataVencimento,
                    criadoPor: req.uid,
                    criadoEm: FieldValue.serverTimestamp(),
                    actualizadoEm: FieldValue.serverTimestamp()
                });
                criadas++;
            }
            await batch.commit();
        }

        await registarAtividade({
            uid: req.uid, nome: req.utilizadorAuth.displayName, role: req.role,
            acao: "GERAR_QUOTAS",
            descricao: `Quotas de ${periodo}: ${criadas} criadas e ${existentes} já existentes.`
        });
        return res.json({
            sucesso: true, mensagem: "Processamento de quotas concluído.",
            periodo, criadas, existentes, totalProcessado: criadas + existentes
        });
    } catch (erro) {
        console.error("Erro ao gerar quotas:", erro);
        return respostaErro(res, 500, "Não foi possível gerar as quotas.");
    }
});

app.get("/api/quotas", verificarConta, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        const periodo = req.query.periodo ? String(req.query.periodo) : null;
        if (periodo && !periodoValido(periodo)) return respostaErro(res, 400, "Período inválido.");

        let query = db.collection("quotas");
        if (req.role === "resident") {
            const perfilSnapshot = await db.collection("utilizadores").doc(req.uid).get();
            if (!perfilSnapshot.exists) return respostaErro(res, 404, "Perfil não encontrado.");
            const apartamento = perfilSnapshot.data().apartamento;
            if (!apartamento || !apartamentoValido(apartamento)) {
                return respostaErro(res, 400, "Conta não associada a um apartamento válido.");
            }
            query = query.where("apartamento", "==", apartamento);
        }
        if (periodo) query = query.where("periodo", "==", periodo);

        const snapshot = await query.limit(500).get();
        const quotas = snapshot.docs.map(doc => {
            const d = doc.data();
            const valor = Number(d.valor || QUOTA_MENSAL);
            const valorPago = Number(d.valorPago || 0);
            const saldo = Math.max(0, Number(d.saldo ?? (valor - valorPago)));
            return {
                id: doc.id, apartamento: d.apartamento, moradorUid: d.moradorUid || null,
                periodo: d.periodo, valor, valorPago, saldo, moeda: d.moeda || "AOA",
                estado: d.estado || "pendente", dataVencimento: dataISO(d.dataVencimento),
                criadoEm: dataISO(d.criadoEm)
            };
        });
        quotas.sort((a, b) => a.periodo.localeCompare(b.periodo) || a.apartamento.localeCompare(b.apartamento));
        return res.json({ sucesso: true, total: quotas.length, quotas });
    } catch (erro) {
        console.error("Erro ao consultar quotas:", erro);
        return respostaErro(res, 500, "Não foi possível consultar as quotas.");
    }
});

// ======================================================
// PAGAMENTOS - MENSAL, PARCIAL E ANUAL
// ======================================================

app.post("/api/pagamentos", verificarConta, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        if (req.role !== "resident") return respostaErro(res, 403, "Apenas moradores podem registar pagamentos.");

        const perfilSnapshot = await db.collection("utilizadores").doc(req.uid).get();
        if (!perfilSnapshot.exists) return respostaErro(res, 404, "Perfil do morador não encontrado.");

        const perfil = perfilSnapshot.data();
        const apartamento = perfil.apartamento;
        if (!apartamento || !apartamentoValido(apartamento)) {
            return respostaErro(res, 400, "A conta não está associada a um apartamento válido.");
        }

        const tipo = String(req.body.tipo || "mensal").trim().toLowerCase();
        const referencia = normalizarReferencia(req.body.referencia);
        if (referencia.length < 3 || referencia.length > 100) {
            return respostaErro(res, 400, "A referência deve ter entre 3 e 100 caracteres.");
        }
        if (!["mensal", "parcial", "anual"].includes(tipo)) {
            return respostaErro(res, 400, "Tipo de pagamento inválido.");
        }

        const pagamentoRef = db.collection("pagamentos").doc(gerarIdReferencia(referencia));
        let respostaPagamento = null;

        await db.runTransaction(async transaction => {
            const referenciaSnapshot = await transaction.get(pagamentoRef);
            if (referenciaSnapshot.exists) throw new Error("REFERENCIA_DUPLICADA");

            const pendentesQuery = db.collection("pagamentos")
                .where("apartamento", "==", apartamento)
                .where("estado", "==", "em_validacao");
            const pendentesSnapshot = await transaction.get(pendentesQuery);
            const pendentes = pendentesSnapshot.docs.map(doc => doc.data());

            let quotaIds = [];
            let periodos = [];
            let quotaRefs = [];
            let valorPagamento;
            let ano = null;
            let quotaId = null;
            let periodo = null;

            if (tipo === "anual") {
                ano = Number(req.body.ano);
                if (!Number.isInteger(ano) || ano < 2027 || ano > 9999) throw new Error("ANO_INVALIDO");

                periodos = obterPeriodosDoAno(ano);
                quotaIds = periodos.map(p => `${apartamento}_${p}`);
                quotaRefs = quotaIds.map(id => db.collection("quotas").doc(id));

                const quotaSnapshots = [];
                for (const ref of quotaRefs) quotaSnapshots.push(await transaction.get(ref));

                for (const snapshot of quotaSnapshots) {
                    if (!snapshot.exists) throw new Error("QUOTAS_ANUAIS_INCOMPLETAS");
                    const q = snapshot.data();
                    const valor = Number(q.valor || QUOTA_MENSAL);
                    const pago = Number(q.valorPago || 0);
                    if (q.apartamento !== apartamento) throw new Error("QUOTA_INCOMPATIVEL");
                    if (valor !== QUOTA_MENSAL || pago !== 0) throw new Error("QUOTA_ANUAL_NAO_DISPONIVEL");
                }

                const conflito = pendentes.some(p =>
                    p.tipo === "anual"
                        ? (p.quotaIds || []).some(id => quotaIds.includes(id))
                        : quotaIds.includes(p.quotaId)
                );
                if (conflito) throw new Error("PAGAMENTO_PENDENTE_EXISTENTE");
                valorPagamento = QUOTA_MENSAL * 12;
            } else {
                quotaId = String(req.body.quotaId || "").trim();
                if (!quotaId || quotaId.length > 120) throw new Error("QUOTA_INVALIDA");
                const quotaRef = db.collection("quotas").doc(quotaId);
                const snapshot = await transaction.get(quotaRef);
                if (!snapshot.exists) throw new Error("QUOTA_NAO_ENCONTRADA");

                const q = snapshot.data();
                if (q.apartamento !== apartamento) throw new Error("QUOTA_INCOMPATIVEL");
                const valor = Number(q.valor || QUOTA_MENSAL);
                const pago = Number(q.valorPago || 0);
                const saldo = valor - pago;
                if (!Number.isSafeInteger(valor) || saldo <= 0) throw new Error("QUOTA_SEM_SALDO");

                valorPagamento = Number(req.body.valor);
                if (!Number.isSafeInteger(valorPagamento) || valorPagamento <= 0) throw new Error("VALOR_INVALIDO");
                if (valorPagamento > saldo) throw new Error("VALOR_SUPERIOR_SALDO");

                const conflito = pendentes.some(p =>
                    p.tipo === "anual"
                        ? (p.quotaIds || []).includes(quotaId)
                        : p.quotaId === quotaId
                );
                if (conflito) throw new Error("PAGAMENTO_PENDENTE_EXISTENTE");

                periodo = q.periodo;
                quotaIds = [quotaId];
                periodos = [periodo];
                quotaRefs = [quotaRef];
            }

            const dados = {
                tipo, ano, quotaId, quotaIds, periodos,
                apartamento, moradorUid: req.uid,
                moradorNome: perfil.nome || req.utilizadorAuth.displayName || "",
                periodo: tipo === "anual" ? `${ano}-01 até ${ano}-12` : periodo,
                valor: valorPagamento, referencia, estado: "em_validacao",
                moeda: "AOA", criadoEm: FieldValue.serverTimestamp(),
                actualizadoEm: FieldValue.serverTimestamp(),
                validadoPor: null, validadoEm: null, justificacaoRejeicao: null
            };
            transaction.create(pagamentoRef, dados);
            respostaPagamento = {
                id: pagamentoRef.id, tipo, ano, quotaId, quotaIds, periodos,
                apartamento, periodo: dados.periodo, valor: valorPagamento,
                referencia, estado: "em_validacao"
            };
        });

        await registarAtividade({
            uid: req.uid, nome: perfil.nome, role: req.role,
            acao: "REGISTAR_PAGAMENTO",
            descricao: tipo === "anual"
                ? `Pagamento anual de ${QUOTA_MENSAL * 12} Kz submetido para ${ano}.`
                : `Pagamento de ${valorPagamentoSeguro(respostaPagamento)} Kz submetido.`,
            apartamento
        });

        return res.status(201).json({
            sucesso: true, mensagem: "Pagamento submetido para validação.",
            pagamento: respostaPagamento
        });
    } catch (erro) {
        console.error("Erro ao registar pagamento:", erro);
        const erros = {
            REFERENCIA_DUPLICADA: [409, "Esta referência já foi utilizada."],
            ANO_INVALIDO: [400, "Ano inválido."],
            QUOTAS_ANUAIS_INCOMPLETAS: [409, "As 12 quotas do ano ainda não foram geradas."],
            QUOTA_INCOMPATIVEL: [403, "A quota não corresponde ao teu apartamento."],
            QUOTA_ANUAL_NAO_DISPONIVEL: [409, "O pagamento anual exige que as 12 quotas estejam totalmente em aberto."],
            PAGAMENTO_PENDENTE_EXISTENTE: [409, "Já existe um pagamento pendente para uma ou mais quotas seleccionadas."],
            QUOTA_INVALIDA: [400, "Quota inválida."],
            QUOTA_NAO_ENCONTRADA: [404, "Quota não encontrada."],
            QUOTA_SEM_SALDO: [400, "Esta quota não possui saldo em dívida."],
            VALOR_INVALIDO: [400, "Introduz um valor de pagamento válido."],
            VALOR_SUPERIOR_SALDO: [400, "O pagamento ultrapassa o saldo em dívida."]
        };
        return erroConhecido(res, erro, erros, "Não foi possível registar o pagamento.");
    }
});

function valorPagamentoSeguro(pagamento) {
    return Number(pagamento?.valor || 0);
}

app.get("/api/pagamentos", verificarConta, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        let query = db.collection("pagamentos");
        if (req.role === "resident") query = query.where("moradorUid", "==", req.uid);
        else if (!["admin", "super_admin"].includes(req.role)) return respostaErro(res, 403, "Acesso não autorizado.");

        const snapshot = await query.limit(500).get();
        const pagamentos = snapshot.docs.map(doc => {
            const d = doc.data();
            return {
                id: doc.id, tipo: d.tipo || "mensal", ano: d.ano || null,
                quotaId: d.quotaId || null, quotaIds: d.quotaIds || [],
                periodos: d.periodos || (d.periodo ? [d.periodo] : []),
                apartamento: d.apartamento, moradorUid: d.moradorUid,
                moradorNome: d.moradorNome, periodo: d.periodo,
                valor: Number(d.valor || 0), referencia: d.referencia,
                moeda: d.moeda || "AOA", estado: d.estado,
                criadoEm: dataISO(d.criadoEm), validadoEm: dataISO(d.validadoEm),
                validadoPor: d.validadoPor || null,
                justificacaoRejeicao: d.justificacaoRejeicao || null
            };
        });
        pagamentos.sort((a, b) => (b.criadoEm || "").localeCompare(a.criadoEm || ""));
        return res.json({ sucesso: true, total: pagamentos.length, pagamentos });
    } catch (erro) {
        console.error("Erro ao consultar pagamentos:", erro);
        return respostaErro(res, 500, "Não foi possível consultar os pagamentos.");
    }
});

app.patch("/api/pagamentos/:id/aprovar", verificarConta, verificarAdministrador, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        const pagamentoId = req.params.id;
        const pagamentoRef = db.collection("pagamentos").doc(pagamentoId);
        let resultado = null;

        await db.runTransaction(async transaction => {
            const pagamentoSnapshot = await transaction.get(pagamentoRef);
            if (!pagamentoSnapshot.exists) throw new Error("PAGAMENTO_NAO_ENCONTRADO");
            const pagamento = pagamentoSnapshot.data();
            if (pagamento.estado !== "em_validacao") throw new Error("PAGAMENTO_JA_PROCESSADO");

            const tipo = pagamento.tipo || "mensal";
            const quotaIds = tipo === "anual" ? pagamento.quotaIds || [] : [pagamento.quotaId];
            if (!quotaIds.length || quotaIds.some(id => !id)) throw new Error("QUOTA_NAO_ENCONTRADA");
            if (tipo === "anual" && (quotaIds.length !== 12 || Number(pagamento.valor) !== QUOTA_MENSAL * 12)) {
                throw new Error("PAGAMENTO_ANUAL_INVALIDO");
            }

            const quotaRefs = quotaIds.map(id => db.collection("quotas").doc(id));
            const quotaSnapshots = [];
            for (const ref of quotaRefs) quotaSnapshots.push(await transaction.get(ref));

            const actualizacoes = [];
            if (tipo === "anual") {
                let total = 0;
                for (let i = 0; i < quotaSnapshots.length; i++) {
                    const snapshot = quotaSnapshots[i];
                    if (!snapshot.exists) throw new Error("QUOTA_NAO_ENCONTRADA");
                    const q = snapshot.data();
                    const valor = Number(q.valor || QUOTA_MENSAL);
                    const pago = Number(q.valorPago || 0);
                    if (q.apartamento !== pagamento.apartamento) throw new Error("QUOTA_INCOMPATIVEL");
                    if (valor !== QUOTA_MENSAL || pago !== 0) throw new Error("SALDO_INSUFICIENTE");
                    total += valor;
                    actualizacoes.push({ ref: quotaRefs[i], valorPago: valor, saldo: 0, estado: "paga" });
                }
                if (total !== Number(pagamento.valor)) throw new Error("PAGAMENTO_ANUAL_INVALIDO");
            } else {
                const snapshot = quotaSnapshots[0];
                if (!snapshot.exists) throw new Error("QUOTA_NAO_ENCONTRADA");
                const q = snapshot.data();
                if (q.apartamento !== pagamento.apartamento) throw new Error("QUOTA_INCOMPATIVEL");

                const valor = Number(q.valor || QUOTA_MENSAL);
                const pago = Number(q.valorPago || 0);
                const montante = Number(pagamento.valor);
                const saldo = valor - pago;
                if (!Number.isSafeInteger(montante) || montante <= 0 || montante > saldo) {
                    throw new Error("SALDO_INSUFICIENTE");
                }

                const novoPago = pago + montante;
                const novoSaldo = valor - novoPago;
                actualizacoes.push({
                    ref: quotaRefs[0], valorPago: novoPago,
                    saldo: novoSaldo, estado: obterEstadoQuota(valor, novoPago)
                });
            }

            for (const item of actualizacoes) {
                transaction.update(item.ref, {
                    valorPago: item.valorPago, saldo: item.saldo,
                    estado: item.estado, moradorUid: pagamento.moradorUid,
                    actualizadoEm: FieldValue.serverTimestamp()
                });
            }

            transaction.update(pagamentoRef, {
                estado: "aprovado", validadoPor: req.uid,
                validadoEm: FieldValue.serverTimestamp(),
                actualizadoEm: FieldValue.serverTimestamp()
            });

            resultado = {
                tipo, valor: pagamento.valor,
                quotasActualizadas: actualizacoes.length,
                estado: "aprovado"
            };
        });

        await registarAtividade({
            uid: req.uid, nome: req.utilizadorAuth.displayName, role: req.role,
            acao: "APROVAR_PAGAMENTO",
            descricao: `Pagamento ${pagamentoId} aprovado. ${resultado.quotasActualizadas} quota(s) actualizada(s).`
        });

        return res.json({
            sucesso: true,
            mensagem: resultado.tipo === "anual"
                ? "Pagamento anual aprovado. As 12 quotas foram liquidadas."
                : "Pagamento aprovado e contabilizado.",
            resultado
        });
    } catch (erro) {
        console.error("Erro ao aprovar pagamento:", erro);
        const erros = {
            PAGAMENTO_NAO_ENCONTRADO: [404, "Pagamento não encontrado."],
            PAGAMENTO_JA_PROCESSADO: [409, "Este pagamento já foi processado."],
            PAGAMENTO_ANUAL_INVALIDO: [409, "Os dados do pagamento anual são inválidos."],
            QUOTA_NAO_ENCONTRADA: [404, "Uma ou mais quotas associadas não foram encontradas."],
            QUOTA_INCOMPATIVEL: [409, "Uma quota não corresponde ao apartamento do pagamento."],
            SALDO_INSUFICIENTE: [409, "Uma ou mais quotas já foram pagas ou alteradas. Não é possível aprovar este pagamento."]
        };
        return erroConhecido(res, erro, erros, "Não foi possível aprovar o pagamento.");
    }
});

app.patch("/api/pagamentos/:id/rejeitar", verificarConta, verificarAdministrador, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        const pagamentoId = req.params.id;
        const justificacao = String(req.body.justificacao || "").trim();
        if (justificacao.length < 5 || justificacao.length > 500) {
            return respostaErro(res, 400, "A justificação deve ter entre 5 e 500 caracteres.");
        }

        const pagamentoRef = db.collection("pagamentos").doc(pagamentoId);
        await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(pagamentoRef);
            if (!snapshot.exists) throw new Error("PAGAMENTO_NAO_ENCONTRADO");
            if (snapshot.data().estado !== "em_validacao") throw new Error("PAGAMENTO_JA_PROCESSADO");

            transaction.update(pagamentoRef, {
                estado: "rejeitado", justificacaoRejeicao: justificacao,
                validadoPor: req.uid, validadoEm: FieldValue.serverTimestamp(),
                actualizadoEm: FieldValue.serverTimestamp()
            });
        });

        await registarAtividade({
            uid: req.uid, nome: req.utilizadorAuth.displayName, role: req.role,
            acao: "REJEITAR_PAGAMENTO",
            descricao: `Pagamento ${pagamentoId} rejeitado. Motivo: ${justificacao}`
        });
        return res.json({
            sucesso: true,
            mensagem: "Pagamento rejeitado. As quotas não foram alteradas."
        });
    } catch (erro) {
        console.error("Erro ao rejeitar pagamento:", erro);
        if (erro.message === "PAGAMENTO_NAO_ENCONTRADO") return respostaErro(res, 404, "Pagamento não encontrado.");
        if (erro.message === "PAGAMENTO_JA_PROCESSADO") return respostaErro(res, 409, "Este pagamento já foi processado.");
        return respostaErro(res, 500, "Não foi possível rejeitar o pagamento.");
    }
});

// ======================================================
// ROTA NÃO ENCONTRADA E ERROS GLOBAIS
// ======================================================

app.use((req, res) => res.status(404).json({
    sucesso: false, erro: "Rota não encontrada.", rota: req.originalUrl
}));

app.use((erro, req, res, next) => {
    console.error("Erro interno:", erro);
    if (res.headersSent) return next(erro);
    return res.status(500).json({
        sucesso: false, erro: "Ocorreu um erro interno no servidor."
    });
});

// ======================================================
// INICIAR SERVIDOR
// ======================================================

const servidor = app.listen(PORT, HOST, () => {
    console.log("------------------------------------------");
    console.log(" CONDOMÍNIO Q18 - API");
    console.log("------------------------------------------");
    console.log(` Servidor: http://${HOST}:${PORT}`);
    console.log(` Apartamentos: ${TOTAL_APARTAMENTOS}`);
    console.log(` Quota mensal: ${QUOTA_MENSAL} Kz`);
    console.log(` Quota anual: ${QUOTA_MENSAL * 12} Kz`);
    console.log(` Vencimento: Dia ${DIA_VENCIMENTO_QUOTA}`);
    console.log(` Primeiro período: ${PRIMEIRO_PERIODO}`);
    console.log("------------------------------------------");
});

servidor.on("error", erro => {
    if (erro.code === "EADDRINUSE") console.error(`A porta ${PORT} já está em utilização.`);
    else console.error("Erro ao iniciar servidor:", erro);
});

process.on("SIGINT", () => {
    console.log("\\nA encerrar API...");
    servidor.close(() => {
        console.log("Servidor encerrado.");
        process.exit(0);
    });
});
