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

const COLECCAO = "multas_condominio";
const ESTADOS = ["pendente", "paga", "anulada"];

function texto(valor, maximo) {
    return typeof valor === "string"
        ? valor.trim().slice(0, maximo)
        : "";
}

function validarData(valor) {
    if (typeof valor !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
        return false;
    }

    const data = new Date(`${valor}T00:00:00.000Z`);

    return !Number.isNaN(data.getTime()) &&
        data.toISOString().slice(0, 10) === valor;
}

function validarValor(valor) {
    return Number.isSafeInteger(valor) && valor > 0;
}

function dataOrdenacao(valor) {
    if (valor && typeof valor.toMillis === "function") {
        return valor.toMillis();
    }

    if (valor && typeof valor.seconds === "number") {
        return valor.seconds * 1000;
    }

    return 0;
}

async function obterApartamentoMorador(uid) {
    const perfil = await db.collection("utilizadores").doc(uid).get();

    if (!perfil.exists) return null;

    const dados = perfil.data();

    if (dados.role !== "resident" || dados.activo === false) {
        return null;
    }

    const apartamento = texto(dados.apartamento, 20);

    return IDS_APARTAMENTOS_Q18.has(apartamento)
        ? apartamento
        : null;
}

async function registar(req, acao, descricao, id, apartamento) {
    await registarAtividade({
        uid: req.uid,
        nome: req.utilizadorAuth?.displayName || "Administrador",
        role: req.role,
        acao,
        descricao,
        alvoUid: id || null,
        apartamento: apartamento || null
    });
}

function validarCampos(dados) {
    const motivo = texto(dados.motivo, 120);
    const descricao = texto(dados.descricao, 3000);
    const apartamento = texto(dados.apartamento, 20);
    const dataMulta = texto(dados.dataMulta, 10);
    const valor = dados.valor;

    if (motivo.length < 3) {
        return { erro: "O motivo deve ter pelo menos 3 caracteres." };
    }

    if (descricao.length < 5) {
        return { erro: "A descricao deve ter pelo menos 5 caracteres." };
    }

    if (!IDS_APARTAMENTOS_Q18.has(apartamento)) {
        return { erro: "Selecciona um apartamento valido do Condomínio Q18." };
    }

    if (!validarValor(valor)) {
        return { erro: "O valor da multa deve ser um numero inteiro positivo em Kz." };
    }

    if (!validarData(dataMulta)) {
        return { erro: "Indica uma data valida para a multa." };
    }

    return {
        dados: {
            motivo,
            descricao,
            apartamento,
            valor,
            dataMulta
        }
    };
}

// CONSULTAR MULTAS
router.get(
    "/",
    verificarConta,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const snapshot = await db.collection(COLECCAO).get();

            let multas = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            if (req.role === "resident") {
                const apartamento = await obterApartamentoMorador(req.uid);

                if (!apartamento) {
                    return res.status(403).json({
                        sucesso: false,
                        erro: "Nao foi possivel validar o apartamento desta conta."
                    });
                }

                multas = multas.filter(
                    multa => multa.apartamento === apartamento
                );
            } else if (!["admin", "super_admin"].includes(req.role)) {
                return res.status(403).json({
                    sucesso: false,
                    erro: "Nao tens permissao para consultar as multas."
                });
            }

            multas.sort((a, b) =>
                dataOrdenacao(b.criadoEm) - dataOrdenacao(a.criadoEm)
            );

            return res.json({
                sucesso: true,
                total: multas.length,
                multas: multas.slice(0, 500)
            });
        } catch (erro) {
            console.error("Erro ao consultar multas:", erro);

            return res.status(500).json({
                sucesso: false,
                erro: "Nao foi possivel consultar as multas."
            });
        }
    }
);

// CRIAR MULTA
router.post(
    "/",
    verificarConta,
    verificarContaComAlteracaoPendente,
    verificarAdministrador,
    async (req, res) => {
        try {
            const validacao = validarCampos(req.body || {});

            if (validacao.erro) {
                return res.status(400).json({
                    sucesso: false,
                    erro: validacao.erro
                });
            }

            const dados = {
                ...validacao.dados,
                estado: "pendente",
                criadoPor: req.uid,
                criadoPorNome: req.utilizadorAuth?.displayName || "Administrador",
                criadoEm: FieldValue.serverTimestamp(),
                actualizadoEm: FieldValue.serverTimestamp(),
                pagoEm: null,
                anuladoEm: null
            };

            const documento = await db.collection(COLECCAO).add(dados);
            const criado = await documento.get();

            await registar(
                req,
                "CRIAR_MULTA",
                `Foi criada uma multa de ${dados.valor} Kz para ${dados.apartamento}. Motivo: ${dados.motivo}.`,
                documento.id,
                dados.apartamento
            );

            return res.status(201).json({
                sucesso: true,
                mensagem: "Multa criada com sucesso.",
                multa: {
                    id: documento.id,
                    ...criado.data()
                }
            });
        } catch (erro) {
            console.error("Erro ao criar multa:", erro);

            return res.status(500).json({
                sucesso: false,
                erro: "Nao foi possivel criar a multa."
            });
        }
    }
);

// EDITAR DADOS OU ESTADO DA MULTA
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
                    erro: "Multa nao encontrada."
                });
            }

            const anterior = existente.data();
            const corpo = req.body || {};
            const actualizacao = {};

            const camposDados = [
                "motivo",
                "descricao",
                "apartamento",
                "valor",
                "dataMulta"
            ];

            const pretendeEditarDados = camposDados.some(
                campo => Object.prototype.hasOwnProperty.call(corpo, campo)
            );

            if (pretendeEditarDados) {
                const dadosCompletos = {
                    motivo: Object.prototype.hasOwnProperty.call(corpo, "motivo")
                        ? corpo.motivo
                        : anterior.motivo,

                    descricao: Object.prototype.hasOwnProperty.call(corpo, "descricao")
                        ? corpo.descricao
                        : anterior.descricao,

                    apartamento: Object.prototype.hasOwnProperty.call(corpo, "apartamento")
                        ? corpo.apartamento
                        : anterior.apartamento,

                    valor: Object.prototype.hasOwnProperty.call(corpo, "valor")
                        ? corpo.valor
                        : anterior.valor,

                    dataMulta: Object.prototype.hasOwnProperty.call(corpo, "dataMulta")
                        ? corpo.dataMulta
                        : anterior.dataMulta
                };

                const validacao = validarCampos(dadosCompletos);

                if (validacao.erro) {
                    return res.status(400).json({
                        sucesso: false,
                        erro: validacao.erro
                    });
                }

                Object.assign(actualizacao, validacao.dados);
            }

            if (Object.prototype.hasOwnProperty.call(corpo, "estado")) {
                const estado = texto(corpo.estado, 20);

                if (!ESTADOS.includes(estado)) {
                    return res.status(400).json({
                        sucesso: false,
                        erro: "Estado invalido. Usa pendente, paga ou anulada."
                    });
                }

                actualizacao.estado = estado;
                actualizacao.pagoEm = estado === "paga"
                    ? anterior.pagoEm || FieldValue.serverTimestamp()
                    : null;

                actualizacao.anuladoEm = estado === "anulada"
                    ? anterior.anuladoEm || FieldValue.serverTimestamp()
                    : null;
            }

            if (!Object.keys(actualizacao).length) {
                return res.status(400).json({
                    sucesso: false,
                    erro: "Nao foram enviados campos validos para actualizar."
                });
            }

            actualizacao.actualizadoEm = FieldValue.serverTimestamp();

            await referencia.update(actualizacao);

            await registar(
                req,
                "ACTUALIZAR_MULTA",
                `A multa ${referencia.id} do apartamento ${anterior.apartamento} foi actualizada.`,
                referencia.id,
                actualizacao.apartamento || anterior.apartamento
            );

            const actualizada = await referencia.get();

            return res.json({
                sucesso: true,
                mensagem: "Multa actualizada com sucesso.",
                multa: {
                    id: referencia.id,
                    ...actualizada.data()
                }
            });
        } catch (erro) {
            console.error("Erro ao actualizar multa:", erro);

            return res.status(500).json({
                sucesso: false,
                erro: "Nao foi possivel actualizar a multa."
            });
        }
    }
);

module.exports = router;
