
const express = require("express");
const router = express.Router();

const { auth, db, FieldValue } = require("../firebase-admin.cjs");

const {
    verificarConta,
    verificarSuperAdministrador,
    verificarContaComAlteracaoPendente
} = require("../middleware/autenticacao.cjs");

const {
    respostaErro
} = require("../utils/respostas.cjs");

const {
    normalizarEmail,
    nomeValido,
    gerarPasswordTemporaria
} = require("../utils/validacoes.cjs");

const {
    registarAtividade
} = require("../utils/actividade.cjs");

// ======================================================
// CRIAR ADMINISTRADOR
// POST /api/administradores
// ======================================================

router.post(
    "/",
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

            const existente = await auth
                .getUserByEmail(email)
                .catch(() => null);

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

            if (novoUid) {
                await auth.deleteUser(novoUid).catch(() => {});

                await db.collection("utilizadores")
                    .doc(novoUid)
                    .delete()
                    .catch(() => {});
            }

            return respostaErro(
                res,
                500,
                "Não foi possível criar o administrador."
            );
        }
    }
);

// ======================================================
// CONSULTAR ADMINISTRADORES
// GET /api/administradores
// ======================================================

router.get(
    "/",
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

// ======================================================
// REDEFINIR PALAVRA-PASSE DO ADMINISTRADOR
// POST /api/administradores/:uid/redefinir-password
// ======================================================

router.post(
    "/:uid/redefinir-password",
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
                return respostaErro(
                    res,
                    400,
                    "A conta está desactivada."
                );
            }

            const password = gerarPasswordTemporaria();

            await auth.updateUser(uid, { password });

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

// ======================================================
// ACTIVAR / DESACTIVAR ADMINISTRADOR
// PATCH /api/administradores/:uid/estado
// ======================================================

router.patch(
    "/:uid/estado",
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

module.exports = router;
