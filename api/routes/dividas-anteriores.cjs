const express = require("express");
const crypto = require("crypto");
const router = express.Router();

const { db, FieldValue } = require("../firebase-admin.cjs");

const {
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente
} = require("../middleware/autenticacao.cjs");

const { respostaErro } = require("../utils/respostas.cjs");

const {
    IDS_APARTAMENTOS_Q18
} = require("../config/condominio.cjs");

const {
    receberComprovativo,
    validarConteudoComprovativo,
    obterExtensaoComprovativo,
    guardarNoR2,
    obterDoR2,
    apagarDoR2
} = require("../utils/comprovativos.cjs");

const { registarAtividade } = require("../utils/actividade.cjs");

const dividasRef = db.collection("dividas_anteriores");
const pagamentosRef = db.collection("pagamentos_dividas_anteriores");
const bloqueiosRef = db.collection("bloqueios_dividas_anteriores");
const referenciasDividasRef = db.collection("reservas_referencias_dividas_anteriores");

function texto(valor, limite = 200) {
    return typeof valor === "string"
        ? valor.trim().slice(0, limite)
        : "";
}

function valorPositivo(valor) {
    return Number.isSafeInteger(valor) && valor > 0;
}

function validarPeriodo(periodo) {
    return typeof periodo === "string" &&
        /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo);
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

async function registar(req, acao, descricao, apartamento) {
    await registarAtividade({
        uid: req.uid,
        nome: req.utilizadorAuth?.displayName || "Administrador",
        role: req.role,
        acao,
        descricao,
        alvoUid: apartamento,
        apartamento
    });
}

function validarDivida(dados) {
    const apartamento = texto(dados.apartamento, 20);
    const tipoRegisto = texto(dados.tipoRegisto, 20);
    const descricao = texto(dados.descricao, 500);

    if (!IDS_APARTAMENTOS_Q18.has(apartamento)) {
        return { erro: "Apartamento inválido." };
    }

    if (!["acumulada", "mensal"].includes(tipoRegisto)) {
        return { erro: "Tipo de registo inválido." };
    }

    let valorOriginal = 0;
    let meses = [];

    if (tipoRegisto === "acumulada") {
        if (!valorPositivo(dados.valor)) {
            return { erro: "Indica um valor acumulado válido em Kz." };
        }

        valorOriginal = dados.valor;
    }

    if (tipoRegisto === "mensal") {
        if (!Array.isArray(dados.meses) || dados.meses.length === 0) {
            return { erro: "Indica pelo menos um mês de dívida." };
        }

        if (dados.meses.length > 120) {
            return { erro: "O número de meses excede o limite permitido." };
        }

        const periodos = new Set();

        for (const item of dados.meses) {
            const periodo = texto(item?.periodo, 7);
            const valor = item?.valor;

            if (!validarPeriodo(periodo) || !valorPositivo(valor)) {
                return { erro: "Existe um mês ou valor inválido." };
            }

            if (periodos.has(periodo)) {
                return { erro: `O período ${periodo} está repetido.` };
            }

            periodos.add(periodo);

            meses.push({
                periodo,
                valor,
                descricao: texto(item.descricao, 200)
            });

            valorOriginal += valor;

            if (!Number.isSafeInteger(valorOriginal)) {
                return { erro: "O valor total da dívida é demasiado elevado." };
            }
        }

        meses.sort((a, b) => a.periodo.localeCompare(b.periodo));
    }

    return {
        dados: {
            apartamento,
            tipoRegisto,
            descricao,
            meses,
            valorOriginal
        }
    };
}

// CONSULTAR DÍVIDAS ANTERIORES
router.get(
    "/",
    verificarConta,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            let snapshot;

            if (req.role === "resident") {
                const apartamento = await obterApartamentoMorador(req.uid);

                if (!apartamento) {
                    return respostaErro(
                        res,
                        403,
                        "Não foi possível validar o apartamento desta conta."
                    );
                }

                snapshot = await dividasRef
                    .where("apartamento", "==", apartamento)
                    .get();

                const dividas = snapshot.docs.map(doc => ({
                    id: doc.id,
                    ...doc.data()
                }));

                // Compatibilidade com dívidas antigas cujo ID era o apartamento.
                const dividaAntiga = await dividasRef.doc(apartamento).get();

                if (
                    dividaAntiga.exists &&
                    !dividas.some(divida => divida.id === dividaAntiga.id)
                ) {
                    dividas.push({
                        id: dividaAntiga.id,
                        ...dividaAntiga.data()
                    });
                }

                return res.json({
                    sucesso: true,
                    total: dividas.length,
                    dividas
                });
            }
            if (!["admin", "super_admin"].includes(req.role)) {
                return respostaErro(res, 403, "Sem permissão para consultar dívidas.");
            }

            snapshot = await dividasRef.get();

            const dividas = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            dividas.sort((a, b) =>
                String(a.apartamento).localeCompare(String(b.apartamento))
            );

            return res.json({
                sucesso: true,
                total: dividas.length,
                dividas
            });
        } catch (erro) {
            console.error("Erro ao consultar dívidas anteriores:", erro);
            return respostaErro(res, 500, "Não foi possível consultar as dívidas.");
        }
    }
);


// CONSULTAR HISTORICO DE PAGAMENTOS DE DIVIDAS ANTERIORES
router.get(
    "/pagamentos",
    verificarConta,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            let snapshot;

            if (req.role === "resident") {
                const apartamento = await obterApartamentoMorador(req.uid);

                if (!apartamento) {
                    return respostaErro(
                        res,
                        403,
                        "Não foi possível validar o apartamento desta conta."
                    );
                }

                snapshot = await pagamentosRef
                    .where("apartamento", "==", apartamento)
                    .get();
            } else {
                if (!["admin", "super_admin"].includes(req.role)) {
                    return respostaErro(
                        res,
                        403,
                        "Sem permissão para consultar pagamentos."
                    );
                }

                snapshot = await pagamentosRef.get();
            }

            const pagamentos = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            pagamentos.sort((a, b) => {
                const dataA = a.criadoEm?.toMillis
                    ? a.criadoEm.toMillis()
                    : 0;

                const dataB = b.criadoEm?.toMillis
                    ? b.criadoEm.toMillis()
                    : 0;

                return dataB - dataA;
            });

            return res.json({
                sucesso: true,
                total: pagamentos.length,
                pagamentos
            });
        } catch (erro) {
            console.error(
                "Erro ao consultar histórico de pagamentos de dívidas anteriores:",
                erro
            );

            return respostaErro(
                res,
                500,
                "Não foi possível consultar o histórico de pagamentos."
            );
        }
    }
);
// REGISTAR DÍVIDA ANTERIOR
router.post(
    "/",
    verificarConta,
    verificarContaComAlteracaoPendente,
    verificarAdministrador,
    async (req, res) => {
        try {
            const validacao = validarDivida(req.body || {});

            if (validacao.erro) {
                return respostaErro(res, 400, validacao.erro);
            }

            const dados = validacao.dados;
            const referencia = dividasRef.doc();

            await db.runTransaction(async transaction => {
                transaction.set(referencia, {
                    apartamento: dados.apartamento,
                    tipoRegisto: dados.tipoRegisto,
                    descricao: dados.descricao,
                    meses: dados.meses,
                    valorOriginal: dados.valorOriginal,
                    valorPago: 0,
                    saldo: dados.valorOriginal,
                    estado: "em_aberto",
                    criadoPor: req.uid,
                    criadoPorNome: req.utilizadorAuth?.displayName || "Administrador",
                    criadoEm: FieldValue.serverTimestamp(),
                    actualizadoEm: FieldValue.serverTimestamp()
                });
            });
            await registar(
                req,
                "DIVIDA_ANTERIOR_CRIADA",
                `Dívida anterior registada: ${dados.valorOriginal} Kz.`,
                dados.apartamento
            );

            return res.status(201).json({
                sucesso: true,
                mensagem: "Dívida anterior registada com sucesso.",
                id: referencia.id,
                apartamento: dados.apartamento,
                valorOriginal: dados.valorOriginal,
                saldo: dados.valorOriginal
            });
        } catch (erro) {
            console.error("Erro ao registar dívida anterior:", erro);
            return respostaErro(res, 500, "Não foi possível registar a dívida anterior.");
        }
    }
);


// SUBMETER PAGAMENTO DE DIVIDA ANTERIOR PELO MORADOR
router.post(
    "/pagamentos",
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

            const apartamento = await obterApartamentoMorador(req.uid);

            if (!apartamento) {
                return respostaErro(
                    res,
                    403,
                    "Não foi possível validar o apartamento desta conta."
                );
            }

            const dividaId = texto(req.body?.dividaId, 150);
            const valor = req.body?.valor;
            const referenciaPagamento = texto(req.body?.referencia, 100)
                .replace(/\s+/g, " ")
                .toUpperCase();

            if (!valorPositivo(valor)) {
                return respostaErro(res, 400, "Indica um valor válido em Kz.");
            }

            if (
                referenciaPagamento.length < 3 ||
                referenciaPagamento.length > 100
            ) {
                return respostaErro(
                    res,
                    400,
                    "A referência deve ter entre 3 e 100 caracteres."
                );
            }

            if (
                !dividaId ||
                dividaId.includes("/") ||
                dividaId === "." ||
                dividaId === ".."
            ) {
                return respostaErro(res, 400, "Identificador da dívida inválido.");
            }

            const dividaRef = dividasRef.doc(dividaId);
            const pagamentoRef = pagamentosRef.doc();
            const referenciaId = crypto
                .createHash("sha256")
                .update(referenciaPagamento, "utf8")
                .digest("hex");
            const reservaReferenciaRef = referenciasDividasRef.doc(referenciaId);

            const resultado = await db.runTransaction(async transaction => {
                const consultaReferencia = pagamentosRef
                    .where("referencia", "==", referenciaPagamento)
                    .limit(1);

                const consultaPendentes = pagamentosRef
                    .where("apartamento", "==", apartamento)
                    .where("estado", "==", "em_validacao")
                    .limit(1);

                const [dividaDoc, referencias, pendentes, reservaDoc] = await Promise.all([
                    transaction.get(dividaRef),
                    transaction.get(consultaReferencia),
                    transaction.get(consultaPendentes),
                    transaction.get(reservaReferenciaRef)
                ]);

                if (!dividaDoc.exists) {
                    throw new Error("DIVIDA_NAO_ENCONTRADA");
                }

                if (dividaDoc.data().apartamento !== apartamento) {
                    throw new Error("DIVIDA_NAO_PERTENCE_APARTAMENTO");
                }

                if (reservaDoc.exists || !referencias.empty) {
                    throw new Error("REFERENCIA_DUPLICADA");
                }

                if (!pendentes.empty) {
                    throw new Error("PAGAMENTO_PENDENTE_EXISTENTE");
                }

                const divida = dividaDoc.data();
                const saldo = divida.saldo;

                if (
                    !Number.isSafeInteger(saldo) ||
                    saldo <= 0
                ) {
                    throw new Error("DIVIDA_SEM_SALDO");
                }

                if (valor !== saldo) {

                    throw new Error("PAGAMENTO_NAO_INTEGRAL");

                }

                transaction.create(reservaReferenciaRef, {
                    referencia: referenciaPagamento,
                    pagamentoId: pagamentoRef.id,
                    apartamento,
                    origem: "morador",
                    criadoPor: req.uid,
                    criadoEm: FieldValue.serverTimestamp()
                });
                transaction.set(pagamentoRef, {
                    apartamento,
                    dividaId,
                    moradorUid: req.uid,
                    nome: req.utilizadorAuth?.displayName || "",
                    valor,
                    referencia: referenciaPagamento,
                    estado: "em_validacao",
                    moeda: "AOA",
                    comprovativo: null,
                    criadoEm: FieldValue.serverTimestamp(),
                    actualizadoEm: FieldValue.serverTimestamp(),
                    validadoPor: null,
                    validadoEm: null,
                    justificativa: null
                });

                return {
                    id: pagamentoRef.id,
                    apartamento,
                    valor
                };
            });

            await registar(
                req,
                "PAGAMENTO_DIVIDA_ANTERIOR_SUBMETIDO",
                `Pagamento de ${resultado.valor} Kz submetido para validação.`,
                apartamento
            );

            return res.status(201).json({
                sucesso: true,
                mensagem: "Pagamento submetido para validação.",
                pagamento: resultado
            });
        } catch (erro) {
            const mapa = {
                DIVIDA_NAO_ENCONTRADA: [
                    404,
                    "Não existe dívida anterior registada para este apartamento."
                ],
                REFERENCIA_DUPLICADA: [
                    409,
                    "Esta referência já foi utilizada."
                ],
                PAGAMENTO_PENDENTE_EXISTENTE: [
                    409,
                    "Já existe um pagamento deste apartamento em validação."
                ],
                DIVIDA_SEM_SALDO: [
                    409,
                    "Esta dívida não tem saldo em aberto."
                ],
                PAGAMENTO_NAO_INTEGRAL: [
                    400,
                    "O pagamento deve corresponder ao saldo total da dívida."
                ]
            };

            if (mapa[erro.message]) {
                return respostaErro(
                    res,
                    mapa[erro.message][0],
                    mapa[erro.message][1]
                );
            }

            console.error("Erro ao submeter pagamento de dívida anterior:", erro);
            return respostaErro(
                res,
                500,
                "Não foi possível submeter o pagamento."
            );
        }
    }
);

// SUBMETER PAGAMENTO DE DIVIDA ANTERIOR PELO MORADOR

// ENVIAR COMPROVATIVO DE PAGAMENTO DE DIVIDA ANTERIOR
router.post(
    "/pagamentos/:id/comprovativo",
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

            const pagamentoId = texto(req.params.id, 150);

            if (!pagamentoId) {
                return respostaErro(res, 400, "Identificador de pagamento invalido.");
            }

            const pagamentoRef = pagamentosRef.doc(pagamentoId);
            const pagamentoDoc = await pagamentoRef.get();

            if (!pagamentoDoc.exists) {
                return respostaErro(res, 404, "Pagamento de divida anterior nao encontrado.");
            }

            const pagamento = pagamentoDoc.data();

            if (
                pagamento.moradorUid !== req.uid ||
                pagamento.apartamento !== await obterApartamentoMorador(req.uid)
            ) {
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
                `comprovativos-dividas-anteriores/${req.uid}/${pagamentoId}/` +
                `${crypto.randomUUID()}.${extensao}`;

            await guardarNoR2(req.file, chaveR2);
            ficheiroGuardado = true;

            await db.runTransaction(async transaction => {
                const actual = await transaction.get(pagamentoRef);

                if (!actual.exists) {
                    throw new Error("PAGAMENTO_DIVIDA_NAO_ENCONTRADO");
                }

                const dados = actual.data();

                if (
                    dados.moradorUid !== req.uid ||
                    dados.apartamento !== pagamento.apartamento
                ) {
                    throw new Error("PAGAMENTO_DIVIDA_SEM_PERMISSAO");
                }

                if (dados.estado !== "em_validacao") {
                    throw new Error("PAGAMENTO_DIVIDA_NAO_PENDENTE");
                }

                if (dados.comprovativo?.key) {
                    throw new Error("COMPROVATIVO_DIVIDA_JA_EXISTE");
                }

                transaction.update(pagamentoRef, {
                    comprovativo: {
                        key: chaveR2,
                        nomeOriginal,
                        tipo: req.file.mimetype,
                        tamanho: req.file.size,
                        enviadoPor: req.uid,
                        enviadoEm: FieldValue.serverTimestamp()
                    },
                    actualizadoEm: FieldValue.serverTimestamp()
                });
            });

            ficheiroGuardado = false;

            return res.status(201).json({
                sucesso: true,
                mensagem: "Comprovativo enviado com sucesso.",
                comprovativo: {
                    nome: nomeOriginal,
                    tipo: req.file.mimetype,
                    tamanho: req.file.size
                }
            });
        } catch (erro) {
            if (ficheiroGuardado && chaveR2) {
                try {
                    await apagarDoR2(chaveR2);
                } catch (erroLimpeza) {
                    console.error("Erro ao limpar comprovativo de divida anterior:", erroLimpeza);
                }
            }

            const mapa = {
                PAGAMENTO_DIVIDA_NAO_ENCONTRADO: [404, "Pagamento nao encontrado."],
                PAGAMENTO_DIVIDA_SEM_PERMISSAO: [403, "Sem permissao para este pagamento."],
                PAGAMENTO_DIVIDA_NAO_PENDENTE: [409, "Pagamento deixou de estar pendente."],
                COMPROVATIVO_DIVIDA_JA_EXISTE: [409, "Este pagamento ja tem comprovativo."],
                R2_NAO_CONFIGURADO: [503, "Armazenamento R2 nao configurado."]
            };

            if (mapa[erro.message]) {
                return respostaErro(res, mapa[erro.message][0], mapa[erro.message][1]);
            }

            console.error("Erro ao enviar comprovativo de divida anterior:", erro);
            return respostaErro(res, 502, "Nao foi possivel guardar o comprovativo.");
        }
    }
);


// CONSULTAR COMPROVATIVO DE PAGAMENTO DE DIVIDA ANTERIOR
router.get(
    "/pagamentos/:id/comprovativo",
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const pagamentoId = texto(req.params.id, 150);

            if (!pagamentoId) {
                return respostaErro(res, 400, "Identificador de pagamento invalido.");
            }

            const pagamentoRef = pagamentosRef.doc(pagamentoId);
            const pagamentoDoc = await pagamentoRef.get();

            if (!pagamentoDoc.exists) {
                return respostaErro(res, 404, "Pagamento de divida anterior nao encontrado.");
            }

            const pagamento = pagamentoDoc.data();
            const comprovativo = pagamento.comprovativo;

            if (!comprovativo?.key) {
                return respostaErro(res, 404, "Este pagamento nao tem comprovativo.");
            }

            if (
                typeof comprovativo.key !== "string" ||
                !comprovativo.key.startsWith("comprovativos-dividas-anteriores/")
            ) {
                return respostaErro(res, 400, "Referencia do comprovativo invalida.");
            }

            const tiposPermitidos = {
                "application/pdf": "pdf",
                "image/jpeg": "jpg",
                "image/png": "png",
                "image/webp": "webp"
            };

            const extensao = tiposPermitidos[comprovativo.tipo];

            if (!extensao) {
                return respostaErro(res, 400, "Formato do comprovativo invalido.");
            }

            const objecto = await obterDoR2(comprovativo.key);

            if (
                !objecto.Body ||
                typeof objecto.Body.transformToByteArray !== "function"
            ) {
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
            if (erro.message === "R2_NAO_CONFIGURADO") {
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

            console.error(
                "Erro ao consultar comprovativo de divida anterior:",
                erro
            );

            return respostaErro(
                res,
                502,
                "Nao foi possivel consultar o comprovativo."
            );
        }
    }
);


// APROVAR PAGAMENTO DE DIVIDA ANTERIOR
router.patch(
    "/pagamentos/:id/aprovar",
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const pagamentoId = texto(req.params.id, 150);

            if (!pagamentoId) {
                return res.status(400).json({
                    sucesso: false,
                    mensagem: "Identificador do pagamento inválido."
                });
            }

            const pagamentoRef = pagamentosRef.doc(pagamentoId);

            const resultado = await db.runTransaction(async transaction => {
                const pagamentoDoc = await transaction.get(pagamentoRef);

                if (!pagamentoDoc.exists) {
                    throw new Error("PAGAMENTO_NAO_ENCONTRADO");
                }

                const pagamento = pagamentoDoc.data();

                if (pagamento.estado !== "em_validacao") {
                    throw new Error("PAGAMENTO_NAO_PENDENTE");
                }

                const comprovativo = pagamento.comprovativo;

                if (
                    !comprovativo ||
                    typeof comprovativo.key !== "string" ||
                    !comprovativo.key.startsWith("comprovativos-dividas-anteriores/") ||
                    ![
                        "application/pdf",
                        "image/jpeg",
                        "image/png",
                        "image/webp"
                    ].includes(comprovativo.tipo)
                ) {
                    throw new Error("COMPROVATIVO_INVALIDO");
                }

                const apartamento = texto(pagamento.apartamento, 20);
                const dividaId = texto(pagamento.dividaId, 150);

                if (
                    !IDS_APARTAMENTOS_Q18.has(apartamento) ||
                    !dividaId ||
                    dividaId.includes("/") ||
                    dividaId === "." ||
                    dividaId === ".." ||
                    !texto(pagamento.moradorUid, 150) ||
                    !valorPositivo(pagamento.valor)
                ) {
                    throw new Error("DADOS_PAGAMENTO_INVALIDOS");
                }

                const dividaRef = dividasRef.doc(dividaId);
                const dividaDoc = await transaction.get(dividaRef);

                if (!dividaDoc.exists) {
                    throw new Error("DIVIDA_NAO_ENCONTRADA");
                }

                if (dividaDoc.data().apartamento !== apartamento) {
                    throw new Error("DADOS_PAGAMENTO_INVALIDOS");
                }

                const divida = dividaDoc.data();

                const valorOriginal = divida.valorOriginal;
                const valorPago = divida.valorPago;
                const saldo = divida.saldo;

                if (
                    !valorPositivo(valorOriginal) ||
                    !Number.isSafeInteger(valorPago) ||
                    valorPago < 0 ||
                    valorPago > valorOriginal ||
                    !Number.isSafeInteger(saldo) ||
                    saldo <= 0 ||
                    saldo !== valorOriginal - valorPago
                ) {
                    throw new Error("SALDO_DIVIDA_INVALIDO");
                }

                if (pagamento.valor !== saldo) {
                    throw new Error("PAGAMENTO_NAO_INTEGRAL");
                }

                const novoValorPago = valorPago + pagamento.valor;
                const novoSaldo = saldo - pagamento.valor;

                if (
                    !Number.isSafeInteger(novoValorPago) ||
                    !Number.isSafeInteger(novoSaldo)
                ) {
                    throw new Error("CALCULO_DIVIDA_INVALIDO");
                }

                let novoEstado = "em_aberto";

                if (novoSaldo === 0) {
                    novoEstado = "paga";
                } else if (novoValorPago > 0) {
                    novoEstado = "parcialmente_paga";
                }

                transaction.update(dividaRef, {
                    valorPago: novoValorPago,
                    saldo: novoSaldo,
                    estado: novoEstado,
                    actualizadoEm: FieldValue.serverTimestamp()
                });

                transaction.update(pagamentoRef, {
                    estado: "aprovado",
                    validadoPor: req.uid,
                    validadoEm: FieldValue.serverTimestamp(),
                    actualizadoEm: FieldValue.serverTimestamp()
                });

                return {
                    apartamento,
                    valor: pagamento.valor,
                    novoSaldo
                };
            });

            await registar(
                req,
                "PAGAMENTO_DIVIDA_ANTERIOR_APROVADO",
                `Pagamento de ${resultado.valor} Kz aprovado. Novo saldo: ${resultado.novoSaldo} Kz.`,
                resultado.apartamento
            );

            return res.json({
                sucesso: true,
                mensagem: "Pagamento da dívida anterior aprovado com sucesso.",
                dados: resultado
            });

        } catch (erro) {
            const erros = {
                PAGAMENTO_NAO_ENCONTRADO: [404, "Pagamento não encontrado."],
                PAGAMENTO_NAO_PENDENTE: [409, "Este pagamento já não está pendente de validação."],
                COMPROVATIVO_INVALIDO: [400, "O pagamento não possui um comprovativo válido."],
                DADOS_PAGAMENTO_INVALIDOS: [400, "Os dados do pagamento são inválidos."],
                DIVIDA_NAO_ENCONTRADA: [404, "Dívida anterior não encontrada."],
                SALDO_DIVIDA_INVALIDO: [409, "O saldo da dívida apresenta inconsistências."],
                PAGAMENTO_NAO_INTEGRAL: [409, "O pagamento deve corresponder ao saldo total da dívida."],
                CALCULO_DIVIDA_INVALIDO: [400, "Não foi possível calcular o novo saldo."]
            };

            const conhecido = erros[erro.message];

            if (conhecido) {
                return res.status(conhecido[0]).json({
                    sucesso: false,
                    mensagem: conhecido[1]
                });
            }

            console.error("[DIVIDAS ANTERIORES] Erro ao aprovar pagamento:", erro);

            return res.status(500).json({
                sucesso: false,
                mensagem: "Ocorreu um erro ao aprovar o pagamento."
            });
        }
    }
);


// REJEITAR PAGAMENTO DE DIVIDA ANTERIOR
router.patch(
    "/pagamentos/:id/rejeitar",
    verificarConta,
    verificarAdministrador,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            const pagamentoId = texto(req.params.id, 150);
            const justificativa = texto(req.body?.justificativa, 500);

            if (!pagamentoId) {
                return res.status(400).json({
                    sucesso: false,
                    mensagem: "Identificador do pagamento inválido."
                });
            }

            if (
                justificativa.length < 5 ||
                justificativa.length > 500
            ) {
                return res.status(400).json({
                    sucesso: false,
                    mensagem: "A justificativa deve ter entre 5 e 500 caracteres."
                });
            }

            const pagamentoRef = pagamentosRef.doc(pagamentoId);

            const resultado = await db.runTransaction(async transaction => {
                const pagamentoDoc = await transaction.get(pagamentoRef);

                if (!pagamentoDoc.exists) {
                    throw new Error("PAGAMENTO_NAO_ENCONTRADO");
                }

                const pagamento = pagamentoDoc.data();

                if (pagamento.estado !== "em_validacao") {
                    throw new Error("PAGAMENTO_NAO_PENDENTE");
                }

                const apartamento = texto(pagamento.apartamento, 20);
                const dividaId = texto(pagamento.dividaId, 150);

                if (
                    !IDS_APARTAMENTOS_Q18.has(apartamento) ||
                    !dividaId ||
                    dividaId.includes("/") ||
                    dividaId === "." ||
                    dividaId === ".."
                ) {
                    throw new Error("DADOS_PAGAMENTO_INVALIDOS");
                }

                const dividaRef = dividasRef.doc(dividaId);
                const dividaDoc = await transaction.get(dividaRef);

                if (
                    !dividaDoc.exists ||
                    dividaDoc.data().apartamento !== apartamento
                ) {
                    throw new Error("DADOS_PAGAMENTO_INVALIDOS");
                }

                transaction.update(pagamentoRef, {
                    estado: "rejeitado",
                    justificativa,
                    validadoPor: req.uid,
                    validadoEm: FieldValue.serverTimestamp(),
                    actualizadoEm: FieldValue.serverTimestamp()
                });

                return {
                    apartamento,
                    moradorUid: pagamento.moradorUid || null,
                    valor: pagamento.valor
                };
            });

            await registar(
                req,
                "PAGAMENTO_DIVIDA_ANTERIOR_REJEITADO",
                `Pagamento de ${resultado.valor} Kz rejeitado para o apartamento ${resultado.apartamento}. Motivo: ${justificativa}`,
                resultado.apartamento
            );

            return res.json({
                sucesso: true,
                mensagem: "Pagamento da dívida anterior rejeitado.",
                dados: resultado
            });

        } catch (erro) {
            const erros = {
                PAGAMENTO_NAO_ENCONTRADO: [404, "Pagamento não encontrado."],
                PAGAMENTO_NAO_PENDENTE: [409, "Este pagamento já foi validado ou deixou de estar pendente."],
                DADOS_PAGAMENTO_INVALIDOS: [400, "Os dados do pagamento são inválidos."]
            };

            const conhecido = erros[erro.message];

            if (conhecido) {
                return res.status(conhecido[0]).json({
                    sucesso: false,
                    mensagem: conhecido[1]
                });
            }

            console.error("[DIVIDAS ANTERIORES] Erro ao rejeitar pagamento:", erro);

            return res.status(500).json({
                sucesso: false,
                mensagem: "Não foi possível rejeitar o pagamento."
            });
        }
    }
);


// REGISTAR PAGAMENTO DE DIVIDA ANTERIOR PELA ADMINISTRACAO
router.post(
    "/pagamentos/administrativo",
    verificarConta,
    verificarContaComAlteracaoPendente,
    verificarAdministrador,
    async (req, res) => {
        try {
            const apartamento = texto(req.body?.apartamento, 20);
            const dividaId = texto(req.body?.dividaId, 150);
            const valor = req.body?.valor;
            const referenciaPagamento = texto(req.body?.referencia, 100)
                .replace(/\s+/g, " ")
                .toUpperCase();
            const observacao = texto(req.body?.observacao, 500);

            if (!IDS_APARTAMENTOS_Q18.has(apartamento)) {
                return respostaErro(res, 400, "Apartamento inválido.");
            }

            if (!valorPositivo(valor)) {
                return respostaErro(res, 400, "Indica um valor válido em Kz.");
            }

            if (
                referenciaPagamento.length < 3 ||
                referenciaPagamento.length > 100
            ) {
                return respostaErro(
                    res,
                    400,
                    "A referência deve ter entre 3 e 100 caracteres."
                );
            }

            if (
                !dividaId ||
                dividaId.includes("/") ||
                dividaId === "." ||
                dividaId === ".."
            ) {
                return respostaErro(res, 400, "Identificador da dívida inválido.");
            }

            const dividaRef = dividasRef.doc(dividaId);
            const pagamentoRef = pagamentosRef.doc();
            const referenciaId = crypto
                .createHash("sha256")
                .update(referenciaPagamento, "utf8")
                .digest("hex");
            const reservaReferenciaRef = referenciasDividasRef.doc(referenciaId);

            const resultado = await db.runTransaction(async transaction => {
                const consultaReferencia = pagamentosRef
                    .where("referencia", "==", referenciaPagamento)
                    .limit(1);

                const [dividaDoc, referencias, reservaDoc] = await Promise.all([
                    transaction.get(dividaRef),
                    transaction.get(consultaReferencia),
                    transaction.get(reservaReferenciaRef)
                ]);

                if (!dividaDoc.exists) {
                    throw new Error("DIVIDA_NAO_ENCONTRADA");
                }

                if (dividaDoc.data().apartamento !== apartamento) {
                    throw new Error("DIVIDA_NAO_PERTENCE_APARTAMENTO");
                }

                if (reservaDoc.exists || !referencias.empty) {
                    throw new Error("REFERENCIA_DUPLICADA");
                }

                const divida = dividaDoc.data();
                const valorOriginal = divida.valorOriginal;
                const valorPago = divida.valorPago;
                const saldo = divida.saldo;

                if (
                    !valorPositivo(valorOriginal) ||
                    !Number.isSafeInteger(valorPago) ||
                    valorPago < 0 ||
                    valorPago > valorOriginal ||
                    !Number.isSafeInteger(saldo) ||
                    saldo <= 0 ||
                    saldo !== valorOriginal - valorPago
                ) {
                    throw new Error("SALDO_DIVIDA_INVALIDO");
                }

                if (valor !== saldo) {

                    throw new Error("PAGAMENTO_NAO_INTEGRAL");

                }

                const novoValorPago = valorPago + valor;
                const novoSaldo = saldo - valor;

                if (
                    !Number.isSafeInteger(novoValorPago) ||
                    !Number.isSafeInteger(novoSaldo)
                ) {
                    throw new Error("CALCULO_DIVIDA_INVALIDO");
                }

                let novoEstado = "em_aberto";

                if (novoSaldo === 0) {
                    novoEstado = "paga";
                } else if (novoValorPago > 0) {
                    novoEstado = "parcialmente_paga";
                }

                transaction.update(dividaRef, {
                    valorPago: novoValorPago,
                    saldo: novoSaldo,
                    estado: novoEstado,
                    actualizadoEm: FieldValue.serverTimestamp()
                });

                transaction.create(reservaReferenciaRef, {
                    referencia: referenciaPagamento,
                    pagamentoId: pagamentoRef.id,
                    apartamento,
                    origem: "administrativo",
                    criadoPor: req.uid,
                    criadoEm: FieldValue.serverTimestamp()
                });
                transaction.set(pagamentoRef, {
                    apartamento,
                    dividaId,
                    moradorUid: null,
                    nome: req.utilizadorAuth?.displayName || "Administrador",
                    valor,
                    referencia: referenciaPagamento,
                    observacao,
                    origem: "administrativo",
                    estado: "aprovado",
                    moeda: "AOA",
                    comprovativo: null,
                    criadoPor: req.uid,
                    criadoPorRole: req.role,
                    criadoEm: FieldValue.serverTimestamp(),
                    actualizadoEm: FieldValue.serverTimestamp(),
                    validadoPor: req.uid,
                    validadoEm: FieldValue.serverTimestamp(),
                    justificativa: null
                });

                return {
                    id: pagamentoRef.id,
                    apartamento,
                    valor,
                    novoValorPago,
                    novoSaldo,
                    novoEstado
                };
            });

            await registar(
                req,
                "PAGAMENTO_DIVIDA_ANTERIOR_REGISTADO_ADMIN",
                `Pagamento administrativo de ${resultado.valor} Kz registado para ${apartamento}. Referência: ${referenciaPagamento}. Novo saldo: ${resultado.novoSaldo} Kz.`,
                apartamento
            );

            return res.status(201).json({
                sucesso: true,
                mensagem: "Pagamento registado com sucesso.",
                dados: resultado
            });

        } catch (erro) {
            const erros = {
                DIVIDA_NAO_ENCONTRADA: [404, "Não existe dívida anterior para este apartamento."],
                REFERENCIA_DUPLICADA: [409, "Esta referência já foi utilizada."],
                SALDO_DIVIDA_INVALIDO: [409, "O saldo da dívida apresenta inconsistências."],
                PAGAMENTO_NAO_INTEGRAL: [409, "O pagamento deve corresponder ao saldo total da dívida."],
                CALCULO_DIVIDA_INVALIDO: [400, "Não foi possível calcular o novo saldo."]
            };

            const conhecido = erros[erro.message];

            if (conhecido) {
                return respostaErro(res, conhecido[0], conhecido[1]);
            }

            console.error("[DIVIDAS ANTERIORES] Erro no registo administrativo:", erro);

            return respostaErro(
                res,
                500,
                "Não foi possível registar o pagamento administrativo."
            );
        }
    }
);

module.exports = router;
