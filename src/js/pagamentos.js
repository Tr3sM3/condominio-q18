import { API_BASE as API_URL } from "./api-config.js";

import { auth } from "../firebase/config.js";
import {
    onAuthStateChanged,
    signOut
} from "firebase/auth";

// ======================================================
// CONFIGURAÃ‡ÃƒO
// ======================================================


let utilizador = null;
let quotas = [];
let pagamentos = [];
let saldoActual = null;

const $ = (id) => document.getElementById(id);

// ======================================================
// FORMATAÃ‡ÃƒO
// ======================================================

function formatarKz(valor) {
    const numero = Number(valor || 0);

    return new Intl.NumberFormat("pt-AO", {
        style: "currency",
        currency: "AOA",
        maximumFractionDigits: 2
    }).format(numero);
}

function formatarData(data) {
    if (!data) return "—";

    let dataConvertida;

    if (typeof data === "string" && /^\d{4}-\d{2}-\d{2}$/.test(data)) {
        const [ano, mes, dia] = data.split("-");
        dataConvertida = new Date(Number(ano), Number(mes) - 1, Number(dia));
    } else {
        dataConvertida = new Date(data);
    }

    if (Number.isNaN(dataConvertida.getTime())) return "—";

    return dataConvertida.toLocaleDateString("pt-AO");
}

function escaparHTML(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caractere => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[caractere]);
}

function numero(valor) {
    const resultado = Number(valor);
    return Number.isFinite(resultado) ? resultado : 0;
}

// ======================================================
// MENSAGENS
// ======================================================

function mostrarAviso(mensagem, tipo = "info") {
    const elemento = $("avisoEstado");

    if (!elemento) return;

    elemento.textContent = mensagem;
    elemento.className = `aviso aviso-${tipo}`;
    elemento.hidden = false;
}

function esconderAviso() {
    const elemento = $("avisoEstado");

    if (!elemento) return;

    elemento.hidden = true;
}

function mostrarMensagemFormulario(mensagem, tipo = "info") {
    const elemento = $("mensagemFormulario");

    if (!elemento) return;

    elemento.textContent = mensagem;
    elemento.className = `mensagem-formulario mensagem-${tipo}`;
    elemento.hidden = false;
}

function limparMensagemFormulario() {
    const elemento = $("mensagemFormulario");

    if (!elemento) return;

    elemento.textContent = "";
    elemento.hidden = true;
}

// ======================================================
// COMUNICAÃ‡ÃƒO COM A API
// ======================================================

async function api(endpoint, opcoes = {}) {
    if (!auth.currentUser) {
        throw new Error("A tua sessão terminou. Inicia sessão novamente.");
    }

    const token = await auth.currentUser.getIdToken();

    const resposta = await fetch(`${API_URL}${endpoint}`, {
        ...opcoes,
        headers: {
            ...(opcoes.body instanceof FormData
                ? {}
                : { "Content-Type": "application/json" }),
            "Authorization": `Bearer ${token}`,
            ...(opcoes.headers || {})
        }
    });

    let dados = {};

    try {
        dados = await resposta.json();
    } catch {
        dados = {};
    }

    if (!resposta.ok) {
        throw new Error(
            dados.erro ||
            dados.message ||
            dados.mensagem ||
            `Erro na comunicação com o servidor (${resposta.status}).`
        );
    }

    return dados;
}

// ======================================================
// LEITURA DOS DADOS
// ======================================================

function obterLista(resposta, chaves) {
    if (Array.isArray(resposta)) return resposta;

    for (const chave of chaves) {
        if (Array.isArray(resposta?.[chave])) {
            return resposta[chave];
        }
    }

    return [];
}

async function carregarQuotas() {
    const resposta = await api("/quotas");

    quotas = obterLista(resposta, [
        "quotas",
        "dados",
        "resultados"
    ]);

    preencherQuotas();
}

async function carregarPagamentos() {
    const resposta = await api("/pagamentos");

    pagamentos = obterLista(resposta, [
        "pagamentos",
        "dados",
        "resultados"
    ]);
}

async function carregarSaldo() {
    const resposta = await api("/estado");

    saldoActual =
        resposta.saldo ||
        resposta.resumo ||
        resposta;

    return resposta;
}

// ======================================================
// QUOTAS
// ======================================================

function obterIdQuota(quota) {
    return quota.id || quota.quotaId || quota.documentId || "";
}

function obterValorQuota(quota) {
    return numero(
        quota.valor ??
        quota.valorQuota ??
        quota.valorTotal
    );
}

function obterValorPagoQuota(quota) {
    return numero(
        quota.valorPago ??
        quota.totalPago ??
        quota.pago
    );
}

function obterSaldoQuota(quota) {
    const saldoInformado = quota.saldo ?? quota.valorEmFalta;

    if (saldoInformado !== undefined && saldoInformado !== null) {
        return Math.max(0, numero(saldoInformado));
    }

    return Math.max(
        0,
        obterValorQuota(quota) - obterValorPagoQuota(quota)
    );
}

function quotaSeleccionada() {
    const select = $("quotaSelect");

    if (!select) return null;

    const id = select.value;

    return quotas.find(quota => obterIdQuota(quota) === id) || null;
}

function preencherQuotas() {
    const select = $("quotaSelect");

    if (!select) return;

    const valorAnterior = select.value;

    const quotasDisponiveis = quotas.filter(quota => {
        return obterSaldoQuota(quota) > 0;
    });

    select.innerHTML = `
        <option value="">Selecciona uma quota</option>
        ${quotasDisponiveis.map(quota => {
            const id = escaparHTML(obterIdQuota(quota));
            const periodo = escaparHTML(
                quota.periodo ||
                quota.mes ||
                quota.descricao ||
                "Quota"
            );

            const saldo = formatarKz(obterSaldoQuota(quota));

            return `
                <option value="${id}">
                    ${periodo} — Em falta: ${saldo}
                </option>
            `;
        }).join("")}
    `;

    if (
        valorAnterior &&
        quotasDisponiveis.some(q => obterIdQuota(q) === valorAnterior)
    ) {
        select.value = valorAnterior;
    }

    actualizarSaldoQuotaHint();
}

function actualizarSaldoQuotaHint() {
    const quota = quotaSeleccionada();
    const hint = $("saldoQuotaHint");

    if (!hint) return;

    if (!quota) {
        hint.textContent = "Selecciona uma quota para consultar o saldo.";
        return;
    }

    hint.textContent =
        `Valor em falta nesta quota: ${formatarKz(obterSaldoQuota(quota))}`;
}

// ======================================================
// RESUMO FINANCEIRO
// ======================================================

function calcularResumo() {
    const totalQuotas = quotas.reduce(
        (total, quota) => total + obterValorQuota(quota),
        0
    );

    const totalPago = quotas.reduce(
        (total, quota) => total + obterValorPagoQuota(quota),
        0
    );

    const saldoCalculado = Math.max(0, totalQuotas - totalPago);

    if ($("totalQuotas")) {
        $("totalQuotas").textContent = formatarKz(totalQuotas);
    }

    if ($("totalPago")) {
        $("totalPago").textContent = formatarKz(totalPago);
    }

    if ($("saldoDivida")) {
        $("saldoDivida").textContent = formatarKz(saldoCalculado);
    }
}

// ======================================================
// HISTÃ“RICO DE PAGAMENTOS
// ======================================================

function textoTipo(pagamento) {
    const tipo = String(pagamento.tipo || "").toLowerCase();

    if (tipo === "mensal") return "Mensal";
    if (tipo === "parcial") return "Parcial";
    if (tipo === "anual") return "Anual";

    return "Pagamento";
}

function renderizarPagamentos() {
    const lista = $("listaPagamentos");

    if (!lista) return;

    const contador = $("contadorPagamentos");

    if (contador) {
        const total = pagamentos.length;
        contador.textContent = `${total} ${total === 1 ? "registo" : "registos"}`;
    }

    if (pagamentos.length === 0) {
        lista.innerHTML = `
            <tr>
                <td colspan="7" class="empty-cell">
                    Ainda não existem pagamentos registados.
                </td>
            </tr>
        `;
        return;
    }

    const estados = {
        em_validacao: "Em validação",
        pendente: "Pendente",
        aprovado: "Aprovado",
        rejeitado: "Rejeitado"
    };

    lista.innerHTML = pagamentos.map(pagamento => {
        const tipo = escaparHTML(textoTipo(pagamento));

        const periodo = escaparHTML(
            pagamento.tipo === "anual"
                ? `${pagamento.ano || ""} (12 meses)`
                : pagamento.periodo || (pagamento.periodos || []).join(", ") || "—"
        );

        const referencia = escaparHTML(
            pagamento.referencia || "—"
        );

        const valor = formatarKz(numero(pagamento.valor));

        const data = formatarData(
            pagamento.dataPagamento ||
            pagamento.data ||
            pagamento.criadoEm
        );

        const estadoOriginal = String(
            pagamento.estado || pagamento.status || "pendente"
        ).toLowerCase();

        const estadoTexto = escaparHTML(
            estados[estadoOriginal] || estadoOriginal
        );

        const estadoClasse = escaparHTML(estadoOriginal);

        const observacao = escaparHTML(
            pagamento.estado === "rejeitado"
                ? pagamento.justificacaoRejeicao || "Pagamento rejeitado"
                : pagamento.estado === "em_validacao"
                    ? "A aguardar validação da administração"
                    : pagamento.estado === "aprovado"
                        ? "Pagamento confirmado"
                        : "—"
        );

        return `
            <tr>
                <td>${data}</td>
                <td>${tipo}</td>
                <td>${periodo}</td>
                <td>${referencia}</td>
                <td><strong>${valor}</strong></td>
                <td>
                    <span class="status-pill status-${estadoClasse}">
                        ${estadoTexto}
                    </span>
                </td>
                <td>${observacao}</td>
            </tr>
        `;
    }).join("");
}
// ======================================================
// CARREGAR TODOS OS DADOS
// ======================================================

async function carregarDados() {
    esconderAviso();

    if ($("actualizarBtn")) {
        $("actualizarBtn").disabled = true;
    }

    try {
        await Promise.all([
            carregarQuotas(),
            carregarPagamentos(),
            carregarSaldo()
        ]);

        calcularResumo();
        renderizarPagamentos();
        preencherQuotas();

    } finally {
        if ($("actualizarBtn")) {
            $("actualizarBtn").disabled = false;
        }
    }
}

// ======================================================
// FORMULÃRIO DE PAGAMENTO
// ======================================================

function actualizarCamposTipo() {
    const tipoPagamento = obterTipoPagamento();
    const anual = tipoPagamento === "anual";

    const mensalCampos = $("mensalCampos");
    const anualCampos = $("anualCampos");
    const quotaSelect = $("quotaSelect");
    const valorPagamento = $("valorPagamento");
    const anoPagamento = $("anoPagamento");

    if (mensalCampos) mensalCampos.hidden = anual;
    if (anualCampos) anualCampos.hidden = !anual;

    if (quotaSelect) {
        quotaSelect.disabled = anual;
        quotaSelect.required = !anual;
    }

    if (valorPagamento) {
        valorPagamento.disabled = anual || tipoPagamento === "mensal";
        valorPagamento.required = tipoPagamento === "parcial";

        if (anual || tipoPagamento === "mensal") {
            valorPagamento.value = "";
        }
    }

    if (anoPagamento) {
        anoPagamento.disabled = !anual;
        anoPagamento.required = anual;
    }

    if ($("valorGroup")) {
        $("valorGroup").hidden = anual;
    }

    if ($("valorLabel")) {
        $("valorLabel").textContent =
            tipoPagamento === "parcial"
                ? "Valor a pagar (Kz)"
                : "Valor da quota (Kz)";
    }

    if ($("valorHint")) {
        $("valorHint").textContent =
            tipoPagamento === "parcial"
                ? "Introduz um valor inferior ao saldo em dívida."
                : "O valor será calculado com base no saldo da quota.";
    }

    if (quotaSelect) {
        actualizarSaldoQuotaHint();
    }
}
function obterTipoPagamento() {
    const opcaoSeleccionada = document.querySelector(
        'input[name="tipoPagamento"]:checked'
    );

    return opcaoSeleccionada?.value || "mensal";
}

function validarFormulario() {
    const tipo = obterTipoPagamento();
    const referencia = $("referenciaPagamento")?.value.trim() || "";

    if (!referencia) {
        throw new Error("Introduz a referência do pagamento.");
    }

    if (tipo === "anual") {
        const ano = Number($("anoPagamento")?.value);

        if (!ano || ano < 2027) {
            throw new Error("Selecciona um ano válido.");
        }

        return {
            tipo: "anual",
            ano,
            referencia
        };
    }

    const quota = quotaSeleccionada();

    if (!quota) {
        throw new Error("Selecciona uma quota.");
    }

    const saldo = obterSaldoQuota(quota);

    if (saldo <= 0) {
        throw new Error("Esta quota já não tem valores em falta.");
    }

    let valor;

    if (tipo === "parcial") {
        valor = Number($("valorPagamento")?.value);

        if (!Number.isFinite(valor) || valor <= 0) {
            throw new Error("Introduz um valor válido.");
        }

        if (valor >= saldo) {
            throw new Error(
                "O pagamento parcial deve ser inferior ao saldo em falta. Para liquidar tudo, selecciona o pagamento mensal."
            );
        }
    } else {
        valor = saldo;
    }

    const periodo = String(quota.periodo || "").trim();

    if (!periodo) {
        throw new Error("A quota seleccionada não tem um período válido. Actualiza a página ou contacta a administração.");
    }

    return {
        tipo: tipo === "parcial" ? "parcial" : "mensal",
        quotaId: obterIdQuota(quota),
        periodo,
        valor,
        referencia
    };
}

async function submeterPagamento(evento) {
    evento.preventDefault();
    limparMensagemFormulario();

    const botao = $("submeterBtn");
    let pagamentoCriado = false;
    let comprovativoEnviado = false;
    let pagamentoId = null;

    if (botao) {
        botao.disabled = true;
        botao.textContent = "A submeter...";
    }

    try {
        const dados = validarFormulario();
        const ficheiro = $("comprovativoPagamento")?.files?.[0];

        if (!ficheiro) {
            throw new Error("Anexa o comprovativo do pagamento.");
        }

        if (ficheiro.size > 5 * 1024 * 1024) {
            throw new Error("O comprovativo nao pode ultrapassar 5 MB.");
        }

        const extensao = ficheiro.name.split(".").pop().toLowerCase();
        const extensoesPermitidas = ["pdf", "jpg", "jpeg", "png", "webp"];

        if (!extensoesPermitidas.includes(extensao)) {
            throw new Error("Formato invalido. Envia PDF, JPG, PNG ou WEBP.");
        }

        const resultado = await api("/pagamentos", {
            method: "POST",
            body: JSON.stringify(dados)
        });

        pagamentoCriado = true;
        pagamentoId = resultado.pagamento?.id;

        if (!pagamentoId) {
            throw new Error("O pagamento foi criado, mas a API nao devolveu o identificador. Contacta a administracao antes de submeter novamente.");
        }

        const formularioFicheiro = new FormData();
        formularioFicheiro.append("comprovativo", ficheiro);

        await api(
            `/pagamentos/${encodeURIComponent(pagamentoId)}/comprovativo`,
            {
                method: "POST",
                body: formularioFicheiro
            }
        );

        comprovativoEnviado = true;

        mostrarMensagemFormulario(
            "Pagamento e comprovativo enviados com sucesso. Aguarda a validacao da administracao.",
            "sucesso"
        );

        $("formPagamento")?.reset();
        actualizarCamposTipo();

        await carregarDados();

    } catch (erro) {
        console.error("Erro ao submeter pagamento:", erro);

        let mensagem;

        if (pagamentoCriado && comprovativoEnviado) {
            mensagem = `O pagamento ${pagamentoId} e o comprovativo foram enviados. A actualizacao da pagina falhou. Actualiza a pagina para consultar o estado.`;
        } else if (pagamentoCriado) {
            mensagem = `O pagamento ${pagamentoId || "(ID nao devolvido)"} foi criado, mas o comprovativo nao foi confirmado. Nao submetas outro pagamento. Contacta a administracao e informa este identificador. Erro: ${erro.message}`;
        } else {
            mensagem = erro.message || "Nao foi possivel submeter o pagamento.";
        }

        mostrarMensagemFormulario(mensagem, "erro");

    } finally {
        if (botao) {
            botao.disabled = false;
            botao.textContent = "Submeter pagamento";
        }
    }
}
// ======================================================
// SESSÃƒO E PERFIL DO MORADOR
// ======================================================

async function verificarAcesso(user) {
    const token = await user.getIdTokenResult(true);

    if (token.claims.role !== "resident") {
        throw new Error("Esta página está disponível apenas para moradores.");
    }

    const resposta = await api("/estado");

    const perfil = resposta.utilizador || resposta.perfil || {};

    const nome = perfil.nome || user.displayName || "Morador";

    const apartamento =
        perfil.apartamento ||
        "Apartamento não identificado";

    if ($("nomeTopo")) {
        $("nomeTopo").textContent = nome;
    }

    if ($("apartamentoTopo")) {
        $("apartamentoTopo").textContent = apartamento;
    }

    const contaActiva =
        perfil.ativo !== false &&
        perfil.ativo !== "false" &&
        perfil.activo !== false &&
        perfil.activo !== "false";

    if (!contaActiva) {
        $("formPagamento").hidden = true;

        throw new Error(
            "A tua conta está desactivada. Contacta a administração."
        );
    }

    return perfil;
}

// ======================================================
// MENU MOBILE
// Mantém o comportamento próprio do painel do morador.
// ======================================================

function configurarMenu() {
    const sidebar = $("sidebar");
    const menuToggle = $("menuToggle");

    if (!sidebar || !menuToggle) return;

    let overlay = document.querySelector(".sidebar-overlay");

    if (!overlay) {
        overlay = document.createElement("div");
        overlay.className = "sidebar-overlay";
        document.body.appendChild(overlay);
    }

    function abrirMenu() {
        sidebar.classList.add("open");
        overlay.classList.add("visible");
        document.body.classList.add("menu-aberto");
        menuToggle.setAttribute("aria-expanded", "true");
    }

    function fecharMenu() {
        sidebar.classList.remove("open");
        overlay.classList.remove("visible");
        document.body.classList.remove("menu-aberto");
        menuToggle.setAttribute("aria-expanded", "false");
    }

    menuToggle.addEventListener("click", () => {
        if (sidebar.classList.contains("open")) {
            fecharMenu();
        } else {
            abrirMenu();
        }
    });

    overlay.addEventListener("click", fecharMenu);

    sidebar.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", fecharMenu);
    });

    document.addEventListener("keydown", evento => {
        if (evento.key === "Escape") {
            fecharMenu();
        }
    });
}

// ======================================================
// EVENTOS
// ======================================================

function configurarEventos() {
    $("formPagamento")?.addEventListener(
        "submit",
        submeterPagamento
    );

    $("actualizarBtn")?.addEventListener("click", async () => {
        try {
            await carregarDados();
        } catch (erro) {
            console.error(erro);
            mostrarAviso(erro.message, "erro");
        }
    });

    $("quotaSelect")?.addEventListener(
        "change",
        actualizarSaldoQuotaHint
    );

    document.querySelectorAll('input[name="tipoPagamento"]').forEach(opcao => {
        opcao.addEventListener("change", actualizarCamposTipo);
    });

    $("logoutBtn")?.addEventListener("click", async () => {
        try {
            await signOut(auth);
            window.location.href = "/";
        } catch (erro) {
            console.error("Erro ao terminar sessão:", erro);
            mostrarAviso("Não foi possível terminar a sessão.", "erro");
        }
    });
}

// ======================================================
// INICIALIZAÃ‡ÃƒO
// ======================================================

configurarEventos();
configurarMenu();
actualizarCamposTipo();

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.href = "/";
        return;
    }

    utilizador = user;

    if ($("nomeTopo")) {
        $("nomeTopo").textContent = "A carregar...";
    }

    if ($("apartamentoTopo")) {
        $("apartamentoTopo").textContent = "---";
    }

    try {
        await verificarAcesso(user);
        await carregarDados();

    } catch (erro) {
        console.error("Erro na inicialização da página:", erro);
        mostrarAviso(erro.message, "erro");
    }
});


