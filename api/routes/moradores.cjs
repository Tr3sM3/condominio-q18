
const express = require("express");
const router = express.Router();

const { auth, db, FieldValue } = require("../firebase-admin.cjs");

const {
    verificarConta,
    verificarAdministrador,
    verificarSuperAdministrador,
    verificarContaComAlteracaoPendente
} = require("../middleware/autenticacao.cjs");

const {
    respostaErro
} = require("../utils/respostas.cjs");

const {
    normalizarApartamento,
    apartamentoValido,
    gerarEmail,
    nomeValido,
    gerarPasswordTemporaria
} = require("../utils/validacoes.cjs");

const {
    registarAtividade
} = require("../utils/actividade.cjs");

// ======================================================
// CRIAR MORADOR
// POST /api/moradores
// ======================================================

router.post(
    "/",
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        let novoUid = null;

        try {
            const nome = String(req.body.nome || "").trim();
            const apartamento = normalizarApartamento(req.body.apartamento);

            if (!nomeValido(nome)) {
                return respostaErro(res, 400, "Introduz um nome válido.");
            }

            if (!apartamentoValido(apartamento)) {
                return respostaErro(res, 400, "Número de apartamento inválido.");
            }

            const apartamentoRef = db
                .collection("apartamentos")
                .doc(apartamento);

            const apartamentoSnapshot = await apartamentoRef.get();

            if (!apartamentoSnapshot.exists) {
                return respostaErro(res, 404, "Apartamento não encontrado.");
            }

            const dadosApartamento = apartamentoSnapshot.data();

            if (
                dadosApartamento.estado === "ocupado" ||
                dadosApartamento.moradorUid
            ) {
                return respostaErro(
                    res,
                    409,
                    "Este apartamento já possui um morador."
                );
            }

            const email = gerarEmail(apartamento);

            const existente = await auth
                .getUserByEmail(email)
                .catch(() => null);

            if (existente) {
                return respostaErro(
                    res,
                    409,
                    "Já existe uma conta para este apartamento."
                );
            }

            const password = gerarPasswordTemporaria();

            const utilizador = await auth.createUser({
                email,
                password,
                displayName: nome,
                disabled: false
            });

            novoUid = utilizador.uid;

            await auth.setCustomUserClaims(novoUid, {
                role: "resident",
                mustChangePassword: true
            });

            const batch = db.batch();

            batch.set(
                db.collection("utilizadores").doc(novoUid),
                {
                    uid: novoUid,
                    nome,
                    email,
                    apartamento,
                    role: "resident",
                    activo: true,
                    deveAlterarPassword: true,
                    criadoPor: req.uid,
                    criadoEm: FieldValue.serverTimestamp(),
                    actualizadoEm: FieldValue.serverTimestamp()
                }
            );

            batch.update(apartamentoRef, {
                estado: "ocupado",
                moradorUid: novoUid,
                moradorNome: nome,
                actualizadoEm: FieldValue.serverTimestamp()
            });

            await batch.commit();

            await registarAtividade({
                uid: req.uid,
                nome: req.utilizadorAuth.displayName,
                role: req.role,
                acao: "CRIAR_MORADOR",
                descricao: `Foi criada uma conta para ${nome}.`,
                alvoUid: novoUid,
                apartamento
            });

            return res.status(201).json({
                sucesso: true,
                mensagem: "Morador criado com sucesso.",
                morador: {
                    uid: novoUid,
                    nome,
                    email,
                    apartamento
                },
                credenciais: {
                    identificador: apartamento,
                    password
                }
            });

        } catch (erro) {
            console.error("Erro ao criar morador:", erro);

            if (novoUid) {
                await auth.deleteUser(novoUid).catch(() => {});
            }

            return respostaErro(
                res,
                500,
                "Não foi possível criar o morador."
            );
        }
    }
);

// ======================================================
// CONSULTAR MORADORES
// GET /api/moradores
// ======================================================

router.get(
    "/",
    verificarConta,
    verificarAdministrador,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("utilizadores")
                .where("role", "==", "resident")
                .get();

            const moradores = snapshot.docs.map(documento => ({
                uid: documento.id,
                ...documento.data()
            }));

            return res.json({
                sucesso: true,
                total: moradores.length,
                moradores
            });

        } catch (erro) {
            console.error("Erro ao consultar moradores:", erro);

            return respostaErro(
                res,
                500,
                "Erro ao consultar moradores."
            );
        }
    }
);

// ======================================================
// REDEFINIR PALAVRA-PASSE
// POST /api/moradores/:uid/redefinir-password
// ======================================================

router.post(
    "/:uid/redefinir-password",
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const uid = req.params.uid;
            const utilizador = await auth.getUser(uid);

            if (utilizador.customClaims?.role !== "resident") {
                return respostaErro(
                    res,
                    400,
                    "A conta seleccionada não é de um morador."
                );
            }

            const password = gerarPasswordTemporaria();

            await auth.updateUser(uid, { password });

            await auth.setCustomUserClaims(uid, {
                ...(utilizador.customClaims || {}),
                role: "resident",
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
                acao: "REDEFINIR_PASSWORD_MORADOR",
                descricao: "Palavra-passe de morador redefinida.",
                alvoUid: uid
            });

            return res.json({
                sucesso: true,
                mensagem: "Palavra-passe redefinida.",
                passwordTemporaria: password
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
// ACTIVAR / DESACTIVAR MORADOR
// PATCH /api/moradores/:uid/estado
// ======================================================

router.patch(
    "/:uid/estado",
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const uid = req.params.uid;
            const activo = req.body.activo;

            if (typeof activo !== "boolean") {
                return respostaErro(res, 400, "Estado inválido.");
            }

            const utilizador = await auth.getUser(uid);

            if (utilizador.customClaims?.role !== "resident") {
                return respostaErro(
                    res,
                    400,
                    "A conta não pertence a um morador."
                );
            }

            await auth.updateUser(uid, {
                disabled: !activo
            });

            await db.collection("utilizadores").doc(uid).set({
                activo,
                actualizadoEm: FieldValue.serverTimestamp()
            }, { merge: true });

            await registarAtividade({
                uid: req.uid,
                nome: req.utilizadorAuth.displayName,
                role: req.role,
                acao: activo ? "ACTIVAR_MORADOR" : "DESACTIVAR_MORADOR",
                descricao: `Estado do morador alterado para ${activo ? "activo" : "desactivado"}.`,
                alvoUid: uid
            });

            return res.json({
                sucesso: true,
                mensagem: "Estado actualizado."
            });

        } catch (erro) {
            console.error("Erro ao alterar estado do morador:", erro);

            return respostaErro(
                res,
                500,
                "Não foi possível actualizar o estado."
            );
        }
    }
);

// ======================================================
// ELIMINAR MORADOR
// DELETE /api/moradores/:uid
// ======================================================

router.delete(
    "/:uid",
    verificarConta,
    verificarSuperAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const uid = req.params.uid;
            const utilizador = await auth.getUser(uid);

            if (utilizador.customClaims?.role !== "resident") {
                return respostaErro(
                    res,
                    400,
                    "Só é possível eliminar contas de moradores."
                );
            }

            const perfilRef = db.collection("utilizadores").doc(uid);
            const perfilSnapshot = await perfilRef.get();

            const perfil = perfilSnapshot.exists
                ? perfilSnapshot.data()
                : {};

            const apartamento = perfil.apartamento;

            const batch = db.batch();

            batch.delete(perfilRef);

            if (apartamento && apartamentoValido(apartamento)) {
                batch.set(
                    db.collection("apartamentos").doc(apartamento),
                    {
                        estado: "disponivel",
                        moradorUid: null,
                        moradorNome: null,
                        actualizadoEm: FieldValue.serverTimestamp()
                    },
                    { merge: true }
                );
            }

            await batch.commit();

            await auth.deleteUser(uid);

            await registarAtividade({
                uid: req.uid,
                nome: req.utilizadorAuth.displayName,
                role: req.role,
                acao: "ELIMINAR_MORADOR",
                descricao: "Conta de morador eliminada.",
                alvoUid: uid,
                apartamento
            });

            return res.json({
                sucesso: true,
                mensagem: "Morador eliminado e apartamento libertado."
            });

        } catch (erro) {
            console.error("Erro ao eliminar morador:", erro);

            return respostaErro(
                res,
                500,
                "Não foi possível eliminar o morador."
            );
        }
    }
);

module.exports = router;
