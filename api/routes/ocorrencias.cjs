const express = require("express");
const router = express.Router();

const { db, FieldValue } = require("../firebase-admin.cjs");
const {
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente
} = require("../middleware/autenticacao.cjs");
const { IDS_APARTAMENTOS_Q18 } = require("../config/condominio.cjs");
const { registarAtividade } = require("../utils/actividade.cjs");

const COLECCAO = "ocorrencias_condominio";
const ESTADOS = ["aberta", "em_tratamento", "resolvida"];

function texto(valor, maximo) {
    return typeof valor === "string" ? valor.trim().slice(0, maximo) : "";
}

function dataOrdenacao(valor) {
    if (valor && typeof valor.toMillis === "function") return valor.toMillis();
    if (valor && typeof valor.seconds === "number") return valor.seconds * 1000;
    return 0;
}

async function registar(req, acao, descricao, id, apartamento = null) {
    await registarAtividade({
        uid: req.uid,
        nome: req.utilizadorAuth?.displayName || "Administrador",
        role: req.role,
        acao,
        descricao,
        alvoUid: id || null,
        apartamento
    });
}

async function obterApartamentoMorador(uid) {
    const perfil = await db.collection("utilizadores").doc(uid).get();

    if (!perfil.exists) return null;

    const dados = perfil.data();
    if (dados.role !== "resident" || dados.activo === false) return null;

    const apartamento = texto(dados.apartamento, 20);
    return IDS_APARTAMENTOS_Q18.has(apartamento) ? apartamento : null;
}

router.get(
    "/",
    verificarConta,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const snapshot = await db.collection(COLECCAO).get();

            let ocorrencias = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            if (req.role === "resident") {
                const apartamento = await obterApartamentoMorador(req.uid);

                if (!apartamento) {
                    return res.status(403).json({
                        sucesso: false,
                        erro: "Não foi possível validar o apartamento desta conta."
                    });
                }

                ocorrencias = ocorrencias.filter(item =>
                    item.destino === "geral" ||
                    (item.destino === "apartamento" &&
                     item.apartamento === apartamento)
                );
            } else if (!["admin", "super_admin"].includes(req.role)) {
                return res.status(403).json({
                    sucesso: false,
                    erro: "Não tens permissão para consultar as ocorrências."
                });
            }

            ocorrencias.sort((a, b) =>
                dataOrdenacao(b.criadoEm) - dataOrdenacao(a.criadoEm)
            );

            return res.json({
                sucesso: true,
                total: ocorrencias.length,
                ocorrencias: ocorrencias.slice(0, 500)
            });
        } catch (erro) {
            console.error("Erro ao consultar ocorrências:", erro);
            return res.status(500).json({
                sucesso: false,
                erro: "Não foi possível consultar as ocorrências."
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
            const descricao = texto(req.body.descricao, 5000);
            const destino = texto(req.body.destino, 20);
            const apartamento = texto(req.body.apartamento, 20);

            if (titulo.length < 3 || descricao.length < 5) {
                return res.status(400).json({
                    sucesso: false,
                    erro: "O título deve ter pelo menos 3 caracteres e a descrição pelo menos 5."
                });
            }

            if (!["geral", "apartamento"].includes(destino)) {
                return res.status(400).json({
                    sucesso: false,
                    erro: "Selecciona um destino válido: geral ou apartamento."
                });
            }

            if (destino === "apartamento" &&
                !IDS_APARTAMENTOS_Q18.has(apartamento)) {
                return res.status(400).json({
                    sucesso: false,
                    erro: "Selecciona um dos apartamentos válidos do Condomínio Q18."
                });
            }

            const dados = {
                titulo,
                descricao,
                destino,
                apartamento: destino === "apartamento" ? apartamento : null,
                estado: "aberta",
                criadoPor: req.uid,
                criadoPorNome: req.utilizadorAuth?.displayName || "Administrador",
                criadoEm: FieldValue.serverTimestamp(),
                actualizadoEm: FieldValue.serverTimestamp(),
                resolvidoEm: null
            };

            const documento = await db.collection(COLECCAO).add(dados);

            await registar(
                req,
                "CRIAR_OCORRENCIA",
                `Foi criada a ocorrência "${titulo}" (${destino}).`,
                documento.id,
                dados.apartamento
            );

            return res.status(201).json({
                sucesso: true,
                mensagem: "Ocorrência criada com sucesso.",
                ocorrencia: { id: documento.id, ...dados }
            });
        } catch (erro) {
            console.error("Erro ao criar ocorrência:", erro);
            return res.status(500).json({
                sucesso: false,
                erro: "Não foi possível criar a ocorrência."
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
                    erro: "Ocorrência não encontrada."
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

            if (Object.prototype.hasOwnProperty.call(corpo, "descricao")) {
                dados.descricao = texto(corpo.descricao, 5000);
                if (dados.descricao.length < 5) {
                    return res.status(400).json({
                        sucesso: false,
                        erro: "A descrição deve ter pelo menos 5 caracteres."
                    });
                }
            }

            if (Object.prototype.hasOwnProperty.call(corpo, "estado")) {
                dados.estado = texto(corpo.estado, 30);
                if (!ESTADOS.includes(dados.estado)) {
                    return res.status(400).json({
                        sucesso: false,
                        erro: "Estado da ocorrência inválido."
                    });
                }

                if (dados.estado === "resolvida" &&
                    existente.data().estado !== "resolvida") {
                    dados.resolvidoEm = FieldValue.serverTimestamp();
                } else if (dados.estado !== "resolvida") {
                    dados.resolvidoEm = null;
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
                "ACTUALIZAR_OCORRENCIA",
                `A ocorrência "${existente.data().titulo}" foi actualizada.`,
                referencia.id,
                existente.data().apartamento || null
            );

            return res.json({
                sucesso: true,
                mensagem: "Ocorrência actualizada com sucesso."
            });
        } catch (erro) {
            console.error("Erro ao actualizar ocorrência:", erro);
            return res.status(500).json({
                sucesso: false,
                erro: "Não foi possível actualizar a ocorrência."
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
                    erro: "Ocorrência não encontrada."
                });
            }

            await referencia.delete();

            await registar(
                req,
                "ELIMINAR_OCORRENCIA",
                `Foi eliminada a ocorrência "${existente.data().titulo}".`,
                referencia.id,
                existente.data().apartamento || null
            );

            return res.json({
                sucesso: true,
                mensagem: "Ocorrência eliminada com sucesso."
            });
        } catch (erro) {
            console.error("Erro ao eliminar ocorrência:", erro);
            return res.status(500).json({
                sucesso: false,
                erro: "Não foi possível eliminar a ocorrência."
            });
        }
    }
);

module.exports = router;