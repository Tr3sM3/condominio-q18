const express = require("express");
const router = express.Router();

const { db, FieldValue } = require("../firebase-admin.cjs");
const {
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente
} = require("../middleware/autenticacao.cjs");
const { registarAtividade } = require("../utils/actividade.cjs");

const COLECCAO = "comunicados_condominio";
const PRIORIDADES = ["normal", "alta", "urgente"];
const ESTADOS = ["rascunho", "publicado", "arquivado"];

function texto(valor, maximo) {
    return typeof valor === "string" ? valor.trim().slice(0, maximo) : "";
}

function dataOrdenacao(valor) {
    if (valor && typeof valor.toMillis === "function") return valor.toMillis();
    if (valor && typeof valor.seconds === "number") return valor.seconds * 1000;
    return 0;
}

async function registar(req, acao, descricao, id) {
    await registarAtividade({
        uid: req.uid,
        nome: req.utilizadorAuth?.displayName || "Administrador",
        role: req.role,
        acao,
        descricao,
        alvoUid: id || null
    });
}

router.get(
    "/",
    verificarConta,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const snapshot = await db.collection(COLECCAO).get();

            let comunicados = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            if (req.role === "resident") {
                comunicados = comunicados.filter(item =>
                    item.estado === "publicado"
                );
            } else if (!["admin", "super_admin"].includes(req.role)) {
                return res.status(403).json({
                    sucesso: false,
                    erro: "Não tens permissão para consultar os comunicados."
                });
            }

            comunicados.sort((a, b) =>
                dataOrdenacao(b.criadoEm) - dataOrdenacao(a.criadoEm)
            );

            return res.json({
                sucesso: true,
                total: comunicados.length,
                comunicados: comunicados.slice(0, 300)
            });
        } catch (erro) {
            console.error("Erro ao consultar comunicados:", erro);
            return res.status(500).json({
                sucesso: false,
                erro: "Não foi possível consultar os comunicados."
            });
        }
    }
);

router.post(
    "/",
    verificarConta,
    verificarContaComAlteracaoPendente,
    verificarAdministrador,
    async (req, res) => {
        try {
            const titulo = texto(req.body.titulo, 120);
            const mensagem = texto(req.body.mensagem, 5000);
            const prioridade = texto(req.body.prioridade, 20) || "normal";
            const estado = texto(req.body.estado, 20) || "rascunho";

            if (titulo.length < 3 || mensagem.length < 5) {
                return res.status(400).json({
                    sucesso: false,
                    erro: "O título deve ter pelo menos 3 caracteres e a mensagem pelo menos 5."
                });
            }

            if (!PRIORIDADES.includes(prioridade) || !ESTADOS.includes(estado)) {
                return res.status(400).json({
                    sucesso: false,
                    erro: "Prioridade ou estado do comunicado inválido."
                });
            }

            const agora = FieldValue.serverTimestamp();

            const dados = {
                titulo,
                mensagem,
                prioridade,
                estado,
                criadoPor: req.uid,
                criadoPorNome: req.utilizadorAuth?.displayName || "Administrador",
                criadoEm: agora,
                actualizadoEm: agora,
                publicadoEm: estado === "publicado" ? agora : null
            };

            const documento = await db.collection(COLECCAO).add(dados);

            await registar(
                req,
                "CRIAR_COMUNICADO",
                `Foi criado o comunicado "${titulo}" (${estado}).`,
                documento.id
            );

            return res.status(201).json({
                sucesso: true,
                mensagem: "Comunicado criado com sucesso.",
                comunicado: { id: documento.id, ...dados }
            });
        } catch (erro) {
            console.error("Erro ao criar comunicado:", erro);
            return res.status(500).json({
                sucesso: false,
                erro: "Não foi possível criar o comunicado."
            });
        }
    }
);

router.patch(
    "/:id",
    verificarConta,
    verificarContaComAlteracaoPendente,
    verificarAdministrador,
    async (req, res) => {
        try {
            const referencia = db.collection(COLECCAO).doc(req.params.id);
            const existente = await referencia.get();

            if (!existente.exists) {
                return res.status(404).json({
                    sucesso: false,
                    erro: "Comunicado não encontrado."
                });
            }

            const dados = {};
            const corpo = req.body || {};

            if (Object.prototype.hasOwnProperty.call(corpo, "titulo")) {
                dados.titulo = texto(corpo.titulo, 120);
                if (dados.titulo.length < 3) {
                    return res.status(400).json({
                        sucesso: false,
                        erro: "O título deve ter pelo menos 3 caracteres."
                    });
                }
            }

            if (Object.prototype.hasOwnProperty.call(corpo, "mensagem")) {
                dados.mensagem = texto(corpo.mensagem, 5000);
                if (dados.mensagem.length < 5) {
                    return res.status(400).json({
                        sucesso: false,
                        erro: "A mensagem deve ter pelo menos 5 caracteres."
                    });
                }
            }

            if (Object.prototype.hasOwnProperty.call(corpo, "prioridade")) {
                dados.prioridade = texto(corpo.prioridade, 20);
                if (!PRIORIDADES.includes(dados.prioridade)) {
                    return res.status(400).json({
                        sucesso: false,
                        erro: "Prioridade inválida."
                    });
                }
            }

            if (Object.prototype.hasOwnProperty.call(corpo, "estado")) {
                dados.estado = texto(corpo.estado, 20);
                if (!ESTADOS.includes(dados.estado)) {
                    return res.status(400).json({
                        sucesso: false,
                        erro: "Estado inválido."
                    });
                }

                if (dados.estado === "publicado" &&
                    existente.data().estado !== "publicado") {
                    dados.publicadoEm = FieldValue.serverTimestamp();
                }
            }

            if (!Object.keys(dados).length) {
                return res.status(400).json({
                    sucesso: false,
                    erro: "Não foram enviados campos válidos para actualizar."
                });
            }

            dados.actualizadoEm = FieldValue.serverTimestamp();
            await referencia.update(dados);

            await registar(
                req,
                "ACTUALIZAR_COMUNICADO",
                `O comunicado "${existente.data().titulo}" foi actualizado.`,
                referencia.id
            );

            return res.json({
                sucesso: true,
                mensagem: "Comunicado actualizado com sucesso."
            });
        } catch (erro) {
            console.error("Erro ao actualizar comunicado:", erro);
            return res.status(500).json({
                sucesso: false,
                erro: "Não foi possível actualizar o comunicado."
            });
        }
    }
);

router.delete(
    "/:id",
    verificarConta,
    verificarContaComAlteracaoPendente,
    verificarAdministrador,
    async (req, res) => {
        try {
            const referencia = db.collection(COLECCAO).doc(req.params.id);
            const existente = await referencia.get();

            if (!existente.exists) {
                return res.status(404).json({
                    sucesso: false,
                    erro: "Comunicado não encontrado."
                });
            }

            await referencia.delete();

            await registar(
                req,
                "ELIMINAR_COMUNICADO",
                `Foi eliminado o comunicado "${existente.data().titulo}".`,
                referencia.id
            );

            return res.json({
                sucesso: true,
                mensagem: "Comunicado eliminado com sucesso."
            });
        } catch (erro) {
            console.error("Erro ao eliminar comunicado:", erro);
            return res.status(500).json({
                sucesso: false,
                erro: "Não foi possível eliminar o comunicado."
            });
        }
    }
);

module.exports = router;