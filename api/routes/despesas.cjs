
const express = require("express");

const router = express.Router();

const { db, FieldValue } = require("../firebase-admin.cjs");

const {
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente
} = require("../middleware/autenticacao.cjs");

const { registarAtividade } = require("../utils/actividade.cjs");

const COLECCAO = "despesas_condominio";

const CATEGORIAS = [
    "Água",
    "Energia",
    "Limpeza",
    "Segurança",
    "Manutenção",
    "Administração",
    "Outros"
];

const ESTADOS = {
    PENDENTE: "pendente",
    APROVADO: "aprovado",
    REJEITADO: "rejeitado"
};

function responderErro(res, status, mensagem) {
    return res.status(status).json({
        sucesso: false,
        erro: mensagem
    });
}

function obterUtilizador(req) {
    return req.utilizadorAuth || req.user || {};
}

function obterUid(utilizador) {
    return utilizador.uid || utilizador.id || null;
}

function obterNome(utilizador) {
    return utilizador.nome ||
        utilizador.displayName ||
        utilizador.email ||
        "Administrador";
}

function obterRole(req) {
    return String(req.role || "").toLowerCase();
}

function validarData(data) {
    if (typeof data !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(data)) {
        return false;
    }

    const dataObjecto = new Date(`${data}T00:00:00.000Z`);

    return !Number.isNaN(dataObjecto.getTime()) &&
        dataObjecto.toISOString().slice(0, 10) === data;
}

function normalizarTexto(valor, limite = 180) {
    if (typeof valor !== "string") return "";
    return valor.trim().slice(0, limite);
}

function converterDespesa(documento) {
    return {
        id: documento.id,
        ...documento.data()
    };
}

/*
|--------------------------------------------------------------------------
| GET /api/despesas
|--------------------------------------------------------------------------
| Administradores: consultam todas as despesas.
| Moradores: consultam apenas despesas aprovadas.
|--------------------------------------------------------------------------
*/

router.get("/", verificarConta, verificarContaComAlteracaoPendente, async (req, res) => {
    try {
        const utilizador = obterUtilizador(req);
        const role = obterRole(req);

        const administrador = [
            "admin",
            "super_admin"
        ].includes(role);

        const snapshot = await db
            .collection(COLECCAO)
            .limit(500)
            .get();

        let despesas = snapshot.docs.map(converterDespesa);

        if (!administrador) {
            despesas = despesas.filter(
                despesa => despesa.estado === ESTADOS.APROVADO
            );
        }

        despesas.sort((a, b) => {
            const dataA = String(a.dataDespesa || "");
            const dataB = String(b.dataDespesa || "");

            if (dataA !== dataB) {
                return dataB.localeCompare(dataA);
            }

            return String(b.criadoEm || "").localeCompare(
                String(a.criadoEm || "")
            );
        });

        return res.status(200).json({
            sucesso: true,
            total: despesas.length,
            despesas
        });

    } catch (erro) {
        console.error("Erro ao consultar despesas:", erro);

        return responderErro(
            res,
            500,
            "Não foi possível consultar as despesas."
        );
    }
});

/*
|--------------------------------------------------------------------------
| POST /api/despesas
|--------------------------------------------------------------------------
| Regista uma despesa.
|
| modeloRegisto = "pendente":
| A despesa aguarda aprovação.
|
| modeloRegisto = "directo":
| A despesa fica aprovada imediatamente.
|--------------------------------------------------------------------------
*/

router.post("/", verificarConta, verificarContaComAlteracaoPendente, verificarAdministrador, async (req, res) => {
    try {
        const utilizador = obterUtilizador(req);

        const uid = obterUid(utilizador);
        const nome = obterNome(utilizador);
        const role = obterRole(req);

        if (!uid) {
            return responderErro(
                res,
                401,
                "Não foi possível identificar o utilizador."
            );
        }

        const descricao = normalizarTexto(req.body.descricao, 180);
        const categoria = normalizarTexto(req.body.categoria, 50);
        const beneficiario = normalizarTexto(req.body.beneficiario, 120);
        const referencia = normalizarTexto(req.body.referencia, 80);
        const observacoes = normalizarTexto(req.body.observacoes, 1000);

        const valor = Number(req.body.valor);
        const dataDespesa = req.body.dataDespesa;
        const modeloRegisto = req.body.modeloRegisto || "pendente";

        if (descricao.length < 3) {
            return responderErro(
                res,
                400,
                "A descrição deve ter pelo menos 3 caracteres."
            );
        }

        if (!CATEGORIAS.includes(categoria)) {
            return responderErro(
                res,
                400,
                "Selecciona uma categoria válida."
            );
        }

        if (!Number.isSafeInteger(valor) || valor <= 0) {
            return responderErro(
                res,
                400,
                "O valor da despesa deve ser um número inteiro superior a zero."
            );
        }

        if (!validarData(dataDespesa)) {
            return responderErro(
                res,
                400,
                "A data da despesa é inválida."
            );
        }

        if (!["pendente", "directo"].includes(modeloRegisto)) {
            return responderErro(
                res,
                400,
                "O modelo de registo seleccionado é inválido."
            );
        }

        const estado = modeloRegisto === "directo"
            ? ESTADOS.APROVADO
            : ESTADOS.PENDENTE;

        const referenciaNormalizada = referencia
            ? referencia.toUpperCase()
            : null;

        const despesaRef = db.collection(COLECCAO).doc();

        const dadosDespesa = {
            descricao,
            categoria,
            valor,
            moeda: "AOA",
            dataDespesa,
            beneficiario: beneficiario || null,
            referencia: referenciaNormalizada,
            observacoes: observacoes || null,

            estado,
            modeloRegisto,

            registadoPorUid: uid,
            registadoPorNome: nome,
            registadoPorRole: role,

            validadoPorUid: estado === ESTADOS.APROVADO ? uid : null,
            validadoPorNome: estado === ESTADOS.APROVADO ? nome : null,
            validadoEm: estado === ESTADOS.APROVADO
                ? FieldValue.serverTimestamp()
                : null,

            motivoRejeicao: null,

            comprovativoUrl: null,

            criadoEm: FieldValue.serverTimestamp(),
            actualizadoEm: FieldValue.serverTimestamp()
        };

        await despesaRef.set(dadosDespesa);

        await registarAtividade({
            uid,
            nome,
            role,
            acao: modeloRegisto === "directo"
                ? "despesa_registada_aprovada"
                : "despesa_registada_pendente",
            descricao: `Registou a despesa "${descricao}" no valor de ${valor} Kz. Estado: ${estado}.`,
            alvoUid: null,
            apartamento: null
        });

        return res.status(201).json({
            sucesso: true,
            mensagem: estado === ESTADOS.APROVADO
                ? "Despesa registada e aprovada com sucesso."
                : "Despesa registada e enviada para validação.",
            despesa: {
                id: despesaRef.id,
                ...dadosDespesa,
                criadoEm: null,
                actualizadoEm: null,
                validadoEm: estado === ESTADOS.APROVADO ? null : null
            }
        });

    } catch (erro) {
        console.error("Erro ao registar despesa:", erro);

        return responderErro(
            res,
            500,
            "Não foi possível registar a despesa."
        );
    }
});

/*
|--------------------------------------------------------------------------
| PATCH /api/despesas/:id/aprovar
|--------------------------------------------------------------------------
| Aprova uma despesa pendente.
|--------------------------------------------------------------------------
*/

router.patch(
    "/:id/aprovar",
    verificarConta,
    verificarContaComAlteracaoPendente,
    verificarAdministrador,
    async (req, res) => {
        try {
            const utilizador = obterUtilizador(req);

            const uid = obterUid(utilizador);
            const nome = obterNome(utilizador);
            const role = obterRole(req);

            const id = normalizarTexto(req.params.id, 150);

            if (!id) {
                return responderErro(res, 400, "Identificador inválido.");
            }

            const referencia = db.collection(COLECCAO).doc(id);

            const resultado = await db.runTransaction(async transaction => {
                const snapshot = await transaction.get(referencia);

                if (!snapshot.exists) {
                    const erro = new Error("DESPESA_NAO_ENCONTRADA");
                    throw erro;
                }

                const despesa = snapshot.data();

                if (despesa.estado !== ESTADOS.PENDENTE) {
                    const erro = new Error("DESPESA_NAO_PENDENTE");
                    throw erro;
                }

                transaction.update(referencia, {
                    estado: ESTADOS.APROVADO,
                    validadoPorUid: uid,
                    validadoPorNome: nome,
                    validadoEm: FieldValue.serverTimestamp(),
                    motivoRejeicao: null,
                    actualizadoEm: FieldValue.serverTimestamp()
                });

                return despesa;
            });

            await registarAtividade({
                uid,
                nome,
                role,
                acao: "despesa_aprovada",
                descricao: `Aprovou a despesa "${resultado.descricao}" no valor de ${resultado.valor} Kz.`,
                alvoUid: null,
                apartamento: null
            });

            return res.status(200).json({
                sucesso: true,
                mensagem: "Despesa aprovada com sucesso."
            });

        } catch (erro) {
            console.error("Erro ao aprovar despesa:", erro);

            if (erro.message === "DESPESA_NAO_ENCONTRADA") {
                return responderErro(res, 404, "Despesa não encontrada.");
            }

            if (erro.message === "DESPESA_NAO_PENDENTE") {
                return responderErro(
                    res,
                    409,
                    "Esta despesa já foi processada."
                );
            }

            return responderErro(
                res,
                500,
                "Não foi possível aprovar a despesa."
            );
        }
    }
);

/*
|--------------------------------------------------------------------------
| PATCH /api/despesas/:id/rejeitar
|--------------------------------------------------------------------------
| Rejeita uma despesa pendente e guarda o motivo.
|--------------------------------------------------------------------------
*/

router.patch(
    "/:id/rejeitar",
    verificarConta,
    verificarContaComAlteracaoPendente,
    verificarAdministrador,
    async (req, res) => {
        try {
            const utilizador = obterUtilizador(req);

            const uid = obterUid(utilizador);
            const nome = obterNome(utilizador);
            const role = obterRole(req);

            const id = normalizarTexto(req.params.id, 150);
            const motivo = normalizarTexto(req.body.motivo, 500);

            if (!id) {
                return responderErro(res, 400, "Identificador inválido.");
            }

            if (motivo.length < 3) {
                return responderErro(
                    res,
                    400,
                    "Indica o motivo da rejeição."
                );
            }

            const referencia = db.collection(COLECCAO).doc(id);

            const resultado = await db.runTransaction(async transaction => {
                const snapshot = await transaction.get(referencia);

                if (!snapshot.exists) {
                    const erro = new Error("DESPESA_NAO_ENCONTRADA");
                    throw erro;
                }

                const despesa = snapshot.data();

                if (despesa.estado !== ESTADOS.PENDENTE) {
                    const erro = new Error("DESPESA_NAO_PENDENTE");
                    throw erro;
                }

                transaction.update(referencia, {
                    estado: ESTADOS.REJEITADO,
                    validadoPorUid: uid,
                    validadoPorNome: nome,
                    validadoEm: FieldValue.serverTimestamp(),
                    motivoRejeicao: motivo,
                    actualizadoEm: FieldValue.serverTimestamp()
                });

                return despesa;
            });

            await registarAtividade({
                uid,
                nome,
                role,
                acao: "despesa_rejeitada",
                descricao: `Rejeitou a despesa "${resultado.descricao}". Motivo: ${motivo}`,
                alvoUid: null,
                apartamento: null
            });

            return res.status(200).json({
                sucesso: true,
                mensagem: "Despesa rejeitada com sucesso."
            });

        } catch (erro) {
            console.error("Erro ao rejeitar despesa:", erro);

            if (erro.message === "DESPESA_NAO_ENCONTRADA") {
                return responderErro(res, 404, "Despesa não encontrada.");
            }

            if (erro.message === "DESPESA_NAO_PENDENTE") {
                return responderErro(
                    res,
                    409,
                    "Esta despesa já foi processada."
                );
            }

            return responderErro(
                res,
                500,
                "Não foi possível rejeitar a despesa."
            );
        }
    }
);

module.exports = router;
