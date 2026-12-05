
const express = require("express");
const router = express.Router();

const { db, FieldValue, Timestamp } = require("../firebase-admin.cjs");

const {
  verificarConta,
  verificarAdministrador,
  verificarContaComAlteracaoPendente,
} = require("../middleware/autenticacao.cjs");

const { respostaErro } = require("../utils/respostas.cjs");

const {
  periodoValido,
  obterDataVencimento,
  dataISO,
  obterEstadoQuota,
  calcularSaldo,
} = require("../utils/validacoes.cjs");

const {
  TOTAL_APARTAMENTOS,
  APARTAMENTOS_Q18,
  QUOTA_MENSAL,
  DIA_VENCIMENTO_QUOTA,
  PRIMEIRO_PERIODO,
} = require("../config/condominio.cjs");

const { registarAtividade } = require("../utils/actividade.cjs");

const apartamentosRef = db.collection("apartamentos");
const quotasRef = db.collection("quotas");

// ======================================================
// GET /api/quotas/configuracao
// Consultar configuração das quotas.
// ======================================================

router.get(
  "/configuracao",
  verificarConta,
  verificarContaComAlteracaoPendente,
  async (req, res) => {
    try {
      return res.json({
        sucesso: true,
        totalApartamentos: TOTAL_APARTAMENTOS,
        quotaMensal: QUOTA_MENSAL,
        quotaAnual: QUOTA_MENSAL * 12,
        moeda: "AOA",
        diaVencimento: DIA_VENCIMENTO_QUOTA,
        primeiroPeriodo: PRIMEIRO_PERIODO,
      });
    } catch (erro) {
      console.error("Erro ao consultar configuração das quotas:", erro);

      return respostaErro(
        res,
        500,
        "Não foi possível carregar a configuração das quotas."
      );
    }
  }
);

// ======================================================
// POST /api/quotas/gerar
// Gerar quotas mensais para todos os apartamentos.
// ======================================================

router.post(
  "/gerar",
  verificarConta,
  verificarAdministrador,
  verificarContaComAlteracaoPendente,
  async (req, res) => {
    try {
      const { periodo } = req.body || {};

      if (!periodoValido(periodo)) {
        return respostaErro(res, 400, "Período inválido.");
      }

      const apartamentos = APARTAMENTOS_Q18.map((numero) => ({
        numero,
        id: `Q18A${numero}`,
      }));

      if (apartamentos.length !== TOTAL_APARTAMENTOS) {
        return respostaErro(
          res,
          500,
          "A configuração dos apartamentos não corresponde ao total definido."
        );
      }

      // Confirmar que todos os apartamentos existem.
      const referencias = apartamentos.map((apartamento) =>
        apartamentosRef.doc(apartamento.id)
      );

      const documentos = await db.getAll(...referencias);

      const inexistentes = documentos
        .filter((doc) => !doc.exists)
        .map((doc) => doc.id);

      if (inexistentes.length > 0) {
        return res.status(409).json({
          sucesso: false,
          erro: "Existem apartamentos que ainda não estão registados.",
          apartamentosEmFalta: inexistentes,
        });
      }

      const dataVencimento = Timestamp.fromDate(
        obterDataVencimento(periodo)
      );

      let criadas = 0;
      let existentes = 0;

      // Criar cada quota dentro de uma transacção.
      // A transacção impede que uma geração simultânea
      // sobrescreva uma quota já criada.
      for (const apartamentoDoc of documentos) {
        const apartamento = apartamentoDoc.data();

        const quotaId = `${apartamentoDoc.id}_${periodo}`;
        const quotaRef = quotasRef.doc(quotaId);

        const foiCriada = await db.runTransaction(
          async (transaction) => {
            const quotaDoc = await transaction.get(quotaRef);

            if (quotaDoc.exists) {
              return false;
            }

            transaction.create(quotaRef, {
              apartamento: apartamentoDoc.id,
              moradorUid: apartamento.moradorUid || null,
              periodo,
              valor: QUOTA_MENSAL,
              valorPago: 0,
              saldo: QUOTA_MENSAL,
              moeda: "AOA",
              estado: "pendente",
              dataVencimento,
              criadoPor: req.uid,
              criadoEm: FieldValue.serverTimestamp(),
              actualizadoEm: FieldValue.serverTimestamp(),
            });

            return true;
          }
        );

        if (foiCriada) {
          criadas++;
        } else {
          existentes++;
        }
      }

      await registarAtividade({
        uid: req.uid,
        nome: req.utilizadorAuth.displayName || "",
        role: req.role,
        acao: "GERAR_QUOTAS",
        descricao:
          `Geração de quotas do período ${periodo}. ` +
          `Criadas: ${criadas}; já existentes: ${existentes}.`,
      });

      return res.json({
        sucesso: true,
        mensagem: "Processamento das quotas concluído.",
        periodo,
        criadas,
        existentes,
        totalProcessado: criadas + existentes,
      });
    } catch (erro) {
      console.error("Erro ao gerar quotas:", erro);

      return respostaErro(
        res,
        500,
        "Não foi possível gerar as quotas."
      );
    }
  }
);

// ======================================================
// GET /api/quotas
// Consultar quotas.
// ======================================================

router.get(
  "/",
  verificarConta,
  verificarContaComAlteracaoPendente,
  async (req, res) => {
    try {
      const { periodo } = req.query;

      if (periodo && !periodoValido(periodo)) {
        return respostaErro(res, 400, "Período inválido.");
      }

      let consulta = quotasRef;

      if (periodo) {
        consulta = consulta.where("periodo", "==", periodo);
      }

      // Os moradores só podem consultar quotas
      // do apartamento associado à sua conta.
      if (req.role === "resident") {
        const perfilDoc = await db
          .collection("utilizadores")
          .doc(req.uid)
          .get();

        if (!perfilDoc.exists) {
          return respostaErro(
            res,
            404,
            "Perfil de utilizador não encontrado."
          );
        }

        const apartamento = perfilDoc.data().apartamento;

        if (!apartamento) {
          return respostaErro(
            res,
            400,
            "A conta não tem um apartamento associado."
          );
        }

        consulta = consulta.where(
          "apartamento",
          "==",
          apartamento
        );
      }

      const snapshot = await consulta.limit(500).get();

      const quotas = snapshot.docs.map((doc) => {
        const dados = doc.data();

        const valor = Number(dados.valor || 0);
        const valorPago = Number(dados.valorPago || 0);
        const saldo = calcularSaldo(valor, valorPago);

        return {
          id: doc.id,
          apartamento: dados.apartamento || "",
          moradorUid: dados.moradorUid || null,
          periodo: dados.periodo || "",
          valor,
          valorPago,
          saldo,
          moeda: dados.moeda || "AOA",
          estado: obterEstadoQuota(
            valor,
            valorPago,
            dados.dataVencimento
          ),
          dataVencimento: dataISO(dados.dataVencimento),
          criadoEm: dataISO(dados.criadoEm),
          actualizadoEm: dataISO(dados.actualizadoEm),
        };
      });

      quotas.sort((a, b) => {
        const comparacaoPeriodo = a.periodo.localeCompare(b.periodo);

        if (comparacaoPeriodo !== 0) {
          return comparacaoPeriodo;
        }

        return a.apartamento.localeCompare(b.apartamento);
      });

      return res.json({
        sucesso: true,
        total: quotas.length,
        quotas,
      });
    } catch (erro) {
      console.error("Erro ao consultar quotas:", erro);

      return respostaErro(
        res,
        500,
        "Não foi possível carregar as quotas."
      );
    }
  }
);

module.exports = router;
