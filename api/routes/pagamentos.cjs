
const express = require("express");
const crypto = require("crypto");
const router = express.Router();

const { db, FieldValue } = require("../firebase-admin.cjs");

const {
  verificarConta,
  verificarAdministrador,
  verificarContaComAlteracaoPendente,
} = require("../middleware/autenticacao.cjs");

const { respostaErro } = require("../utils/respostas.cjs");
const {
  receberComprovativo,
  validarConteudoComprovativo,
  obterExtensaoComprovativo,
  guardarNoR2,
  obterDoR2,
  apagarDoR2,
} = require("../utils/comprovativos.cjs");

const {
  normalizarReferencia,
  gerarIdReferencia,
  periodoValido,
  calcularSaldo,
  obterEstadoQuota,
  dataISO,
} = require("../utils/validacoes.cjs");

const {
  QUOTA_MENSAL,
  PRIMEIRO_PERIODO,
} = require("../config/condominio.cjs");

const { registarAtividade } = require("../utils/actividade.cjs");

const VALOR_QUOTA_ANUAL = QUOTA_MENSAL * 12;

const pagamentosRef = db.collection("pagamentos");
const quotasRef = db.collection("quotas");
const bloqueiosRef = db.collection("pagamento_bloqueios");

function erroConhecido(res, erro, mapa, mensagemPadrao) {
  const item = mapa[erro.message];

  if (item) {
    return respostaErro(res, item[0], item[1]);
  }

  console.error("Erro no módulo de pagamentos:", erro);

  return respostaErro(res, 500, mensagemPadrao);
}

function obterQuotaIds(pagamento) {
  return Array.isArray(pagamento.quotaIds)
    ? pagamento.quotaIds
    : pagamento.quotaId
      ? [pagamento.quotaId]
      : [];
}

function obterPeriodosAnuais(ano) {
  return Array.from(
    { length: 12 },
    (_, indice) =>
      `${ano}-${String(indice + 1).padStart(2, "0")}`
  );
}

function validarPeriodosAnuais(ano, periodos) {
  const esperados = obterPeriodosAnuais(ano);

  return (
    Array.isArray(periodos) &&
    periodos.length === 12 &&
    esperados.every((periodo, indice) => periodo === periodos[indice])
  );
}

function valorInteiroPositivo(valor) {
  return Number.isSafeInteger(valor) && valor > 0;
}

function registarActividadeSegura(dados) {
  registarAtividade(dados).catch((erro) => {
    console.error("Erro ao registar actividade financeira:", erro);
  });
}

// ======================================================
// POST /api/pagamentos
// Submissão de pagamentos pelos moradores.
// ======================================================

router.post(
  "/",
  verificarConta,
  verificarContaComAlteracaoPendente,
  async (req, res) => {
    try {
      if (req.role !== "resident") {
        return respostaErro(
          res,
          403,
          "Apenas os moradores podem submeter pagamentos."
        );
      }

      const {
        tipo,
        periodo,
        ano,
        quotaId,
        valor,
        referencia,
      } = req.body || {};

      const perfilRef = db.collection("utilizadores").doc(req.uid);
      const perfilDoc = await perfilRef.get();

      if (!perfilDoc.exists) {
        return respostaErro(res, 404, "Perfil de morador não encontrado.");
      }

      const perfil = perfilDoc.data();
      const apartamento = String(perfil.apartamento || "")
        .trim()
        .toUpperCase();

      if (!apartamento) {
        return respostaErro(
          res,
          400,
          "O perfil não tem um apartamento associado."
        );
      }

      if (!["mensal", "parcial", "anual"].includes(tipo)) {
        return respostaErro(res, 400, "Tipo de pagamento inválido.");
      }

      const referenciaNormalizada = normalizarReferencia(referencia);

      if (
        referenciaNormalizada.length < 3 ||
        referenciaNormalizada.length > 100
      ) {
        return respostaErro(
          res,
          400,
          "A referência deve ter entre 3 e 100 caracteres."
        );
      }

      const pagamentoId = gerarIdReferencia(referenciaNormalizada);
      const pagamentoRef = pagamentosRef.doc(pagamentoId);

      const resultado = await db.runTransaction(async (transaction) => {
        // ------------------------------
        // Todas as leituras primeiro.
        // ------------------------------

        const pagamentoExistente = await transaction.get(pagamentoRef);

        if (pagamentoExistente.exists) {
          throw new Error("REFERENCIA_DUPLICADA");
        }

        let quotaIds = [];
        let periodos = [];
        let periodoPagamento = null;
        let anoPagamento = null;
        let valorPagamento = 0;

        if (tipo === "anual") {
          const anoNumero = Number(ano);

          if (
            !Number.isInteger(anoNumero) ||
            anoNumero < 2027 ||
            String(ano).length !== 4
          ) {
            throw new Error("ANO_INVALIDO");
          }

          anoPagamento = anoNumero;
          periodos = obterPeriodosAnuais(anoNumero);

          if (periodos[0] < PRIMEIRO_PERIODO) {
            throw new Error("ANO_INVALIDO");
          }

          quotaIds = periodos.map(
            (periodoAnual) => `${apartamento}_${periodoAnual}`
          );
        } else {
          if (!periodoValido(periodo)) {
            throw new Error("QUOTA_INVALIDA");
          }

          if (typeof quotaId !== "string" || !quotaId.trim()) {
            throw new Error("QUOTA_INVALIDA");
          }

          quotaIds = [quotaId.trim()];
          periodos = [periodo];
          periodoPagamento = periodo;
        }

        const quotaRefs = quotaIds.map((id) => quotasRef.doc(id));
        const bloqueioDocsRefs = quotaIds.map(
          (id) => bloqueiosRef.doc(id)
        );

        const consultaPendentes = pagamentosRef
          .where("apartamento", "==", apartamento)
          .where("estado", "==", "em_validacao")
          .limit(500);

        const [quotaDocs, bloqueioDocs, pagamentosPendentes] =
          await Promise.all([
            Promise.all(
              quotaRefs.map((ref) => transaction.get(ref))
            ),
            Promise.all(
              bloqueioDocsRefs.map((ref) => transaction.get(ref))
            ),
            transaction.get(consultaPendentes),
          ]);

        if (quotaDocs.some((doc) => !doc.exists)) {
          if (tipo === "anual") {
            throw new Error("QUOTAS_ANUAIS_INCOMPLETAS");
          }

          throw new Error("QUOTA_NAO_ENCONTRADA");
        }

        // ------------------------------
        // Validar quotas.
        // ------------------------------

        for (let i = 0; i < quotaDocs.length; i++) {
          const quotaDoc = quotaDocs[i];
          const quota = quotaDoc.data();

          if (
            quota.apartamento !== apartamento ||
            quota.periodo !== periodos[i]
          ) {
            throw new Error("QUOTA_INCOMPATIVEL");
          }

          const valorQuota = Number(quota.valor);
          const valorPago = Number(quota.valorPago || 0);

          if (
            !Number.isSafeInteger(valorQuota) ||
            !Number.isSafeInteger(valorPago) ||
            valorPago < 0 ||
            valorPago > valorQuota
          ) {
            throw new Error("QUOTA_DADOS_INVALIDOS");
          }

          if (tipo === "anual") {
            if (
              valorQuota !== QUOTA_MENSAL ||
              valorPago !== 0
            ) {
              throw new Error("QUOTA_ANUAL_NAO_DISPONIVEL");
            }
          }
        }

        // ------------------------------
        // Verificar pagamentos pendentes.
        // ------------------------------

        const quotasSeleccionadas = new Set(quotaIds);

        for (const doc of pagamentosPendentes.docs) {
          const pagamentoPendente = doc.data();
          const idsPendentes = obterQuotaIds(pagamentoPendente);

          if (idsPendentes.some((id) => quotasSeleccionadas.has(id))) {
            throw new Error("PAGAMENTO_PENDENTE_EXISTENTE");
          }
        }

        // ------------------------------
        // Verificar bloqueios.
        // ------------------------------

        for (let i = 0; i < bloqueioDocs.length; i++) {
          const bloqueioDoc = bloqueioDocs[i];

          if (!bloqueioDoc.exists) {
            continue;
          }

          const bloqueio = bloqueioDoc.data();

          if (bloqueio.pagamentoId) {
            const pagamentoBloqueado = pagamentosPendentes.docs.some(
              (doc) => doc.id === bloqueio.pagamentoId
            );

            if (pagamentoBloqueado) {
              throw new Error("PAGAMENTO_PENDENTE_EXISTENTE");
            }
          }
        }

        // ------------------------------
        // Calcular valor.
        // ------------------------------

        if (tipo === "anual") {
          valorPagamento = VALOR_QUOTA_ANUAL;
        } else {
          const quota = quotaDocs[0].data();

          const saldo = calcularSaldo(
            Number(quota.valor),
            Number(quota.valorPago || 0)
          );

          if (saldo <= 0) {
            throw new Error("QUOTA_SEM_SALDO");
          }

          valorPagamento = Number(valor);

          if (!valorInteiroPositivo(valorPagamento)) {
            throw new Error("VALOR_INVALIDO");
          }

          if (valorPagamento > saldo) {
            throw new Error("VALOR_SUPERIOR_SALDO");
          }
        }

        // ------------------------------
        // Preparar pagamento.
        // ------------------------------

        const novoPagamento = {
          tipo,
          ano: anoPagamento,
          quotaId: tipo === "anual" ? null : quotaIds[0],
          quotaIds,
          periodos,
          apartamento,
          moradorUid: req.uid,
          nome: perfil.nome || "",
          periodo: periodoPagamento,
          valor: valorPagamento,
          referencia: referenciaNormalizada,
          estado: "em_validacao",
          moeda: "AOA",
          criadoEm: FieldValue.serverTimestamp(),
          actualizadoEm: FieldValue.serverTimestamp(),
          validadoPor: null,
          validadoEm: null,
        };

        // ------------------------------
        // Escritas só depois das leituras.
        // ------------------------------

        transaction.set(pagamentoRef, novoPagamento);

        for (const bloqueioRef of bloqueioDocsRefs) {
          transaction.set(bloqueioRef, {
            pagamentoId,
            apartamento,
            moradorUid: req.uid,
            criadoEm: FieldValue.serverTimestamp(),
          });
        }

        return {
          id: pagamentoId,
          ...novoPagamento,
        };
      });

      registarActividadeSegura({
        uid: req.uid,
        nome: perfil.nome || "",
        role: req.role,
        acao: "SUBMETER_PAGAMENTO",
        descricao: `Submissão de pagamento de ${resultado.valor} Kz para o apartamento ${apartamento}.`,
        apartamento,
      });

      return res.status(201).json({
        sucesso: true,
        mensagem: "Pagamento submetido e aguarda validação.",
        pagamento: resultado,
      });
    } catch (erro) {
      const mapaErros = {
        REFERENCIA_DUPLICADA: [
          409,
          "Esta referência já foi utilizada.",
        ],
        ANO_INVALIDO: [
          400,
          "Ano inválido. Os pagamentos anuais começam em 2027.",
        ],
        QUOTAS_ANUAIS_INCOMPLETAS: [
          409,
          "As 12 quotas do ano ainda não foram geradas.",
        ],
        QUOTA_INCOMPATIVEL: [
          403,
          "A quota não pertence ao apartamento associado à conta.",
        ],
        QUOTA_ANUAL_NAO_DISPONIVEL: [
          409,
          "Uma ou mais quotas anuais já têm pagamentos registados.",
        ],
        PAGAMENTO_PENDENTE_EXISTENTE: [
          409,
          "Já existe um pagamento pendente para uma ou mais quotas seleccionadas.",
        ],
        QUOTA_INVALIDA: [
          400,
          "Quota ou período inválido.",
        ],
        QUOTA_NAO_ENCONTRADA: [
          404,
          "Quota não encontrada.",
        ],
        QUOTA_SEM_SALDO: [
          400,
          "Esta quota não tem saldo em dívida.",
        ],
        QUOTA_DADOS_INVALIDOS: [
          409,
          "Os dados financeiros da quota são inválidos.",
        ],
        VALOR_INVALIDO: [
          400,
          "O valor do pagamento deve ser um número inteiro positivo.",
        ],
        VALOR_SUPERIOR_SALDO: [
          400,
          "O valor indicado é superior ao saldo em dívida.",
        ],
      };

      return erroConhecido(
        res,
        erro,
        mapaErros,
        "Não foi possível submeter o pagamento."
      );
    }
  }
);

// ======================================================

// ======================================================
// POST /api/pagamentos/:id/comprovativo
// Envio de comprovativo pelo morador.
// ======================================================

router.post(
  "/:id/comprovativo",
  verificarConta,
  verificarContaComAlteracaoPendente,
  receberComprovativo,
  async (req, res) => {
    let chaveR2 = null;
    let ficheiroGuardado = false;

    try {
      if (req.role !== "resident") {
        return respostaErro(res, 403, "Apenas os moradores podem enviar comprovativos.");
      }

      if (!req.file) {
        return respostaErro(res, 400, "Selecciona um ficheiro para enviar.");
      }

      if (!validarConteudoComprovativo(req.file)) {
        return respostaErro(res, 400, "Conteudo do ficheiro invalido.");
      }

      const pagamentoId = req.params.id;
      const pagamentoRef = pagamentosRef.doc(pagamentoId);
      const pagamentoDoc = await pagamentoRef.get();

      if (!pagamentoDoc.exists) {
        return respostaErro(res, 404, "Pagamento nao encontrado.");
      }

      const pagamento = pagamentoDoc.data();

      if (pagamento.moradorUid !== req.uid) {
        return respostaErro(res, 403, "Nao tens permissao para este pagamento.");
      }

      if (pagamento.estado !== "em_validacao") {
        return respostaErro(res, 409, "O pagamento nao esta em validacao.");
      }

      if (pagamento.comprovativo?.key) {
        return respostaErro(res, 409, "Este pagamento ja tem comprovativo.");
      }

      const extensao = obterExtensaoComprovativo(req.file);

      if (!extensao) {
        return respostaErro(res, 400, "Formato de ficheiro nao permitido.");
      }

      const nomeOriginal = String(req.file.originalname || "comprovativo")
        .replace(/[\r\n"]/g, "")
        .replace(/[^\w.\- ]/g, "_")
        .slice(0, 120) || "comprovativo";

      chaveR2 =
        `comprovativos/${req.uid}/${pagamentoId}/` +
        `${crypto.randomUUID()}.${extensao}`;

      await guardarNoR2(req.file, chaveR2);
      ficheiroGuardado = true;

      await db.runTransaction(async (transaction) => {
        const actual = await transaction.get(pagamentoRef);

        if (!actual.exists) {
          throw new Error("PAGAMENTO_NAO_ENCONTRADO");
        }

        const dados = actual.data();

        if (dados.moradorUid !== req.uid) {
          throw new Error("PAGAMENTO_SEM_PERMISSAO");
        }

        if (dados.estado !== "em_validacao") {
          throw new Error("PAGAMENTO_NAO_PENDENTE");
        }

        if (dados.comprovativo?.key) {
          throw new Error("COMPROVATIVO_JA_EXISTE");
        }

        transaction.update(pagamentoRef, {
          comprovativo: {
            key: chaveR2,
            nomeOriginal,
            tipo: req.file.mimetype,
            tamanho: req.file.size,
            enviadoPor: req.uid,
            enviadoEm: FieldValue.serverTimestamp(),
          },
          actualizadoEm: FieldValue.serverTimestamp(),
        });
      });

      ficheiroGuardado = false;

      return res.status(201).json({
        sucesso: true,
        mensagem: "Comprovativo enviado com sucesso.",
        comprovativo: {
          nome: nomeOriginal,
          tipo: req.file.mimetype,
          tamanho: req.file.size,
        },
      });
    } catch (erro) {
      if (ficheiroGuardado && chaveR2) {
        try {
          await apagarDoR2(chaveR2);
        } catch (erroLimpeza) {
          console.error("Erro ao limpar ficheiro R2:", erroLimpeza);
        }
      }

      const mapa = {
        PAGAMENTO_NAO_ENCONTRADO: [404, "Pagamento nao encontrado."],
        PAGAMENTO_SEM_PERMISSAO: [403, "Sem permissao para este pagamento."],
        PAGAMENTO_NAO_PENDENTE: [409, "Pagamento deixou de estar pendente."],
        COMPROVATIVO_JA_EXISTE: [409, "O pagamento ja tem comprovativo."],
        R2_NAO_CONFIGURADO: [503, "Armazenamento R2 nao configurado."],
      };

      if (mapa[erro.message]) {
        return respostaErro(res, mapa[erro.message][0], mapa[erro.message][1]);
      }

      console.error("Erro ao enviar comprovativo:", erro);
      return respostaErro(res, 502, "Nao foi possivel guardar o comprovativo.");
    }
  }
);


// ======================================================
// GET /api/pagamentos/:id/comprovativo
// Consulta privada do comprovativo pelos administradores.
// ======================================================

router.get(
  "/:id/comprovativo",
  verificarConta,
  verificarAdministrador,
  verificarContaComAlteracaoPendente,
  async (req, res) => {
    try {
      const pagamentoRef = pagamentosRef.doc(req.params.id);
      const pagamentoDoc = await pagamentoRef.get();

      if (!pagamentoDoc.exists) {
        return respostaErro(res, 404, "Pagamento nao encontrado.");
      }

      const pagamento = pagamentoDoc.data();
      const comprovativo = pagamento.comprovativo;

      if (!comprovativo?.key) {
        return respostaErro(res, 404, "Este pagamento nao tem comprovativo.");
      }

      if (!comprovativo.key.startsWith("comprovativos/")) {
        return respostaErro(res, 400, "Referencia do comprovativo invalida.");
      }

      const tiposPermitidos = {
        "application/pdf": "pdf",
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
      };

      const extensao = tiposPermitidos[comprovativo.tipo];

      if (!extensao) {
        return respostaErro(res, 400, "Formato do comprovativo invalido.");
      }

      const objecto = await obterDoR2(comprovativo.key);

      if (!objecto.Body || typeof objecto.Body.transformToByteArray !== "function") {
        throw new Error("CONTEUDO_R2_INDISPONIVEL");
      }

      const bytes = await objecto.Body.transformToByteArray();

      res.setHeader("Content-Type", comprovativo.tipo);
      res.setHeader(
        "Content-Disposition",
        `inline; filename="comprovativo.${extensao}"`
      );
      res.setHeader("Content-Length", bytes.length);
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");

      return res.status(200).end(Buffer.from(bytes));
    } catch (erro) {
      if (
        erro.message === "R2_NAO_CONFIGURADO"
      ) {
        return respostaErro(
          res,
          503,
          "Armazenamento de comprovativos nao configurado."
        );
      }

      if (
        erro.name === "NoSuchKey" ||
        erro.$metadata?.httpStatusCode === 404
      ) {
        return respostaErro(
          res,
          404,
          "O ficheiro do comprovativo nao foi encontrado."
        );
      }

      console.error("Erro ao consultar comprovativo:", erro);

      return respostaErro(
        res,
        502,
        "Nao foi possivel consultar o comprovativo."
      );
    }
  }
);

// GET /api/pagamentos
// Consulta de pagamentos.
// ======================================================

router.get(
  "/",
  verificarConta,
  verificarContaComAlteracaoPendente,
  async (req, res) => {
    try {
      let consulta = pagamentosRef;

      if (req.role === "resident") {
        consulta = consulta.where("moradorUid", "==", req.uid);
      }

      const snapshot = await consulta.limit(500).get();

      const pagamentos = snapshot.docs.map((doc) => {
        const dados = doc.data();

        return {
          id: doc.id,
          tipo: dados.tipo || "",
          ano: dados.ano || null,
          quotaId: dados.quotaId || null,
          quotaIds: dados.quotaIds || [],
          periodos: dados.periodos || [],
          apartamento: dados.apartamento || "",
          moradorUid: dados.moradorUid || null,
          nome: dados.nome || "",
          periodo: dados.periodo || null,
          valor: Number(dados.valor || 0),
          referencia: dados.referencia || "",
          estado: dados.estado || "",
          moeda: dados.moeda || "AOA",
          justificativa: dados.justificativa || null,
          temComprovativo: Boolean(dados.comprovativo?.key),
          comprovativo: dados.comprovativo?.key
            ? {
                nome: dados.comprovativo.nomeOriginal || "comprovativo",
                tipo: dados.comprovativo.tipo || "",
                tamanho: Number(dados.comprovativo.tamanho || 0),
                enviadoEm: dataISO(dados.comprovativo.enviadoEm),
              }
            : null,
          criadoEm: dataISO(dados.criadoEm),
          actualizadoEm: dataISO(dados.actualizadoEm),
          validadoPor: dados.validadoPor || null,
          validadoEm: dataISO(dados.validadoEm),
        };
      });

      pagamentos.sort((a, b) => {
        return new Date(b.criadoEm || 0) - new Date(a.criadoEm || 0);
      });

      return res.json({
        sucesso: true,
        total: pagamentos.length,
        pagamentos,
      });
    } catch (erro) {
      console.error("Erro ao consultar pagamentos:", erro);

      return respostaErro(
        res,
        500,
        "Não foi possível carregar os pagamentos."
      );
    }
  }
);

// ======================================================
// PATCH /api/pagamentos/:id/aprovar
// Aprovação de pagamentos pelos administradores.
// ======================================================

router.patch(
  "/:id/aprovar",
  verificarConta,
  verificarAdministrador,
  verificarContaComAlteracaoPendente,
  async (req, res) => {
    try {
      const pagamentoId = req.params.id;
      const pagamentoRef = pagamentosRef.doc(pagamentoId);

      const resultado = await db.runTransaction(async (transaction) => {
        const pagamentoDoc = await transaction.get(pagamentoRef);

        if (!pagamentoDoc.exists) {
          throw new Error("PAGAMENTO_NAO_ENCONTRADO");
        }

        const pagamento = pagamentoDoc.data();

        if (pagamento.estado !== "em_validacao") {
          throw new Error("PAGAMENTO_JA_VALIDADO");
        }

        if (
          !pagamento.comprovativo?.key ||
          !pagamento.comprovativo.key.startsWith("comprovativos/")
        ) {
          throw new Error("COMPROVATIVO_OBRIGATORIO");
        }
        const quotaIds = obterQuotaIds(pagamento);

        if (
          !Array.isArray(pagamento.quotaIds) ||
          !pagamento.apartamento ||
          !pagamento.moradorUid
        ) {
          throw new Error("PAGAMENTO_QUOTA_INVALIDO");
        }

        if (pagamento.tipo === "anual") {
          const ano = Number(pagamento.ano);

          if (
            !Number.isInteger(ano) ||
            ano < 2027 ||
            !validarPeriodosAnuais(ano, pagamento.periodos) ||
            quotaIds.length !== 12 ||
            Number(pagamento.valor) !== VALOR_QUOTA_ANUAL
          ) {
            throw new Error("PAGAMENTO_ANUAL_INVALIDO");
          }

          const idsEsperados = pagamento.periodos.map(
            (periodo) => `${pagamento.apartamento}_${periodo}`
          );

          if (!idsEsperados.every((id, indice) => id === quotaIds[indice])) {
            throw new Error("PAGAMENTO_ANUAL_INVALIDO");
          }
        } else if (
          !["mensal", "parcial"].includes(pagamento.tipo) ||
          quotaIds.length !== 1 ||
          pagamento.periodo !== pagamento.periodos?.[0]
        ) {
          throw new Error("PAGAMENTO_QUOTA_INVALIDO");
        }

        const quotaRefs = quotaIds.map((id) => quotasRef.doc(id));
        const bloqueioDocsRefs = quotaIds.map(
          (id) => bloqueiosRef.doc(id)
        );

        // Todas as leituras antes das escritas.
        const [quotaDocs, bloqueioDocs] = await Promise.all([
          Promise.all(
            quotaRefs.map((ref) => transaction.get(ref))
          ),
          Promise.all(
            bloqueioDocsRefs.map((ref) => transaction.get(ref))
          ),
        ]);

        if (quotaDocs.some((doc) => !doc.exists)) {
          throw new Error("QUOTA_NAO_ENCONTRADA");
        }

        const quotasActualizadas = [];

        if (pagamento.tipo === "anual") {
          let totalAnual = 0;

          for (let i = 0; i < quotaDocs.length; i++) {
            const quotaDoc = quotaDocs[i];
            const quota = quotaDoc.data();

            if (
              quota.apartamento !== pagamento.apartamento ||
              quota.periodo !== pagamento.periodos[i]
            ) {
              throw new Error("QUOTA_INCOMPATIVEL");
            }

            if (
              Number(quota.valor) !== QUOTA_MENSAL ||
              Number(quota.valorPago || 0) !== 0
            ) {
              throw new Error("QUOTA_ANUAL_NAO_DISPONIVEL");
            }

            totalAnual += Number(quota.valor);

            quotasActualizadas.push({
              ref: quotaDoc.ref,
              quota,
              valorPago: Number(quota.valor),
            });
          }

          if (totalAnual !== Number(pagamento.valor)) {
            throw new Error("PAGAMENTO_ANUAL_INVALIDO");
          }
        } else {
          const quotaDoc = quotaDocs[0];
          const quota = quotaDoc.data();

          if (
            quota.apartamento !== pagamento.apartamento ||
            quota.periodo !== pagamento.periodo
          ) {
            throw new Error("QUOTA_INCOMPATIVEL");
          }

          const valorQuota = Number(quota.valor);
          const valorPagoActual = Number(quota.valorPago || 0);

          if (
            !Number.isSafeInteger(valorQuota) ||
            !Number.isSafeInteger(valorPagoActual) ||
            valorPagoActual < 0 ||
            valorPagoActual > valorQuota
          ) {
            throw new Error("QUOTA_DADOS_INVALIDOS");
          }

          const saldo = calcularSaldo(valorQuota, valorPagoActual);
          const valorPagamento = Number(pagamento.valor);

          if (
            !valorInteiroPositivo(valorPagamento) ||
            valorPagamento > saldo
          ) {
            throw new Error("VALOR_SUPERIOR_SALDO");
          }

          quotasActualizadas.push({
            ref: quotaDoc.ref,
            quota,
            valorPago: valorPagamento,
          });
        }

        // Actualizar quotas.
        for (const item of quotasActualizadas) {
          const novoValorPago =
            Number(item.quota.valorPago || 0) + item.valorPago;

          const novoSaldo = calcularSaldo(
            Number(item.quota.valor),
            novoValorPago
          );

          const novoEstado = obterEstadoQuota(
            Number(item.quota.valor),
            novoValorPago,
            item.quota.dataVencimento
          );

          transaction.update(item.ref, {
            valorPago: novoValorPago,
            saldo: novoSaldo,
            estado: novoEstado,
            moradorUid: pagamento.moradorUid,
            actualizadoEm: FieldValue.serverTimestamp(),
          });
        }

        // Libertar bloqueios associados ao pagamento.
        for (let i = 0; i < bloqueioDocs.length; i++) {
          const bloqueioDoc = bloqueioDocs[i];

          if (
            bloqueioDoc.exists &&
            bloqueioDoc.data().pagamentoId === pagamentoId
          ) {
            transaction.delete(bloqueioDoc.ref);
          }
        }

        transaction.update(pagamentoRef, {
          estado: "aprovado",
          validadoPor: req.uid,
          validadoEm: FieldValue.serverTimestamp(),
          actualizadoEm: FieldValue.serverTimestamp(),
        });

        return {
          apartamento: pagamento.apartamento,
          moradorUid: pagamento.moradorUid,
          nome: pagamento.nome || "",
          valor: Number(pagamento.valor),
          tipo: pagamento.tipo,
        };
      });

      registarActividadeSegura({
        uid: req.uid,
        nome: req.utilizadorAuth.displayName || "",
        role: req.role,
        acao: "APROVAR_PAGAMENTO",
        descricao: `Pagamento de ${resultado.valor} Kz aprovado para o apartamento ${resultado.apartamento}.`,
        alvoUid: resultado.moradorUid,
        apartamento: resultado.apartamento,
      });

      return res.json({
        sucesso: true,
        mensagem: "Pagamento aprovado com sucesso.",
      });
    } catch (erro) {
      const mapaErros = {
        PAGAMENTO_NAO_ENCONTRADO: [
          404,
          "Pagamento não encontrado.",
        ],
        PAGAMENTO_JA_VALIDADO: [
          409,
          "Este pagamento já foi validado ou deixou de estar pendente.",
        ],
        COMPROVATIVO_OBRIGATORIO: [
          409,
          "O pagamento ainda nao tem comprovativo anexado.",
        ],
        PAGAMENTO_ANUAL_INVALIDO: [
          400,
          "Os dados do pagamento anual não são válidos.",
        ],
        PAGAMENTO_QUOTA_INVALIDO: [
          400,
          "Os dados da quota associados ao pagamento não são válidos.",
        ],
        QUOTA_NAO_ENCONTRADA: [
          404,
          "Uma ou mais quotas associadas ao pagamento não foram encontradas.",
        ],
        QUOTA_INCOMPATIVEL: [
          403,
          "Uma quota não pertence ao apartamento associado ao pagamento.",
        ],
        QUOTA_ANUAL_NAO_DISPONIVEL: [
          409,
          "Uma ou mais quotas anuais já foram pagas ou não estão disponíveis.",
        ],
        QUOTA_DADOS_INVALIDOS: [
          409,
          "Os dados financeiros da quota são inválidos.",
        ],
        VALOR_SUPERIOR_SALDO: [
          400,
          "O valor do pagamento é superior ao saldo da quota.",
        ],
      };

      return erroConhecido(
        res,
        erro,
        mapaErros,
        "Não foi possível aprovar o pagamento."
      );
    }
  }
);

// ======================================================
// PATCH /api/pagamentos/:id/rejeitar
// Rejeição com libertação da quota para nova submissão.
// ======================================================

router.patch(
  "/:id/rejeitar",
  verificarConta,
  verificarAdministrador,
  verificarContaComAlteracaoPendente,
  async (req, res) => {
    try {
      const justificativa = String(req.body?.justificativa || "").trim();

      if (
        justificativa.length < 5 ||
        justificativa.length > 500
      ) {
        return respostaErro(
          res,
          400,
          "A justificativa deve ter entre 5 e 500 caracteres."
        );
      }

      const pagamentoId = req.params.id;
      const pagamentoRef = pagamentosRef.doc(pagamentoId);

      const resultado = await db.runTransaction(async (transaction) => {
        const pagamentoDoc = await transaction.get(pagamentoRef);

        if (!pagamentoDoc.exists) {
          throw new Error("PAGAMENTO_NAO_ENCONTRADO");
        }

        const pagamento = pagamentoDoc.data();

        if (pagamento.estado !== "em_validacao") {
          throw new Error("PAGAMENTO_JA_VALIDADO");
        }

        const quotaIds = obterQuotaIds(pagamento);

        const bloqueioDocsRefs = quotaIds.map(
          (id) => bloqueiosRef.doc(id)
        );

        // Ler todos os bloqueios antes de escrever.
        const bloqueioDocs = await Promise.all(
          bloqueioDocsRefs.map((ref) => transaction.get(ref))
        );

        transaction.update(pagamentoRef, {
          estado: "rejeitado",
          justificativa,
          validadoPor: req.uid,
          validadoEm: FieldValue.serverTimestamp(),
          actualizadoEm: FieldValue.serverTimestamp(),
        });

        // Libertar cada quota bloqueada por este pagamento.
        for (const bloqueioDoc of bloqueioDocs) {
          if (
            bloqueioDoc.exists &&
            bloqueioDoc.data().pagamentoId === pagamentoId
          ) {
            transaction.delete(bloqueioDoc.ref);
          }
        }

        return {
          apartamento: pagamento.apartamento,
          moradorUid: pagamento.moradorUid || null,
          valor: Number(pagamento.valor || 0),
        };
      });

      registarActividadeSegura({
        uid: req.uid,
        nome: req.utilizadorAuth.displayName || "",
        role: req.role,
        acao: "REJEITAR_PAGAMENTO",
        descricao: `Pagamento de ${resultado.valor} Kz rejeitado para o apartamento ${resultado.apartamento}. Motivo: ${justificativa}`,
        alvoUid: resultado.moradorUid,
        apartamento: resultado.apartamento,
      });

      return res.json({
        sucesso: true,
        mensagem: "Pagamento rejeitado. A quota está disponível para nova submissão.",
      });
    } catch (erro) {
      const mapaErros = {
        PAGAMENTO_NAO_ENCONTRADO: [
          404,
          "Pagamento não encontrado.",
        ],
        PAGAMENTO_JA_VALIDADO: [
          409,
          "Este pagamento já foi validado ou deixou de estar pendente.",
        ],
      };

      return erroConhecido(
        res,
        erro,
        mapaErros,
        "Não foi possível rejeitar o pagamento."
      );
    }
  }
);

module.exports = router;
