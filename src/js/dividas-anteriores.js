import { API_BASE } from "./api-config.js";
import { auth } from "../firebase/config.js";
import { onAuthStateChanged, signOut } from "firebase/auth";

const $ = id => document.getElementById(id);
const BASE = `${API_BASE}/dividas-anteriores`;

const APARTAMENTOS = [
    "Q18A01","Q18A02","Q18A03","Q18A04",
    "Q18A11","Q18A12","Q18A13","Q18A14",
    "Q18A21","Q18A22","Q18A23","Q18A24",
    "Q18A31","Q18A32","Q18A33","Q18A34",
    "Q18A41","Q18A42","Q18A43","Q18A44",
    "Q18A51","Q18A52","Q18A53","Q18A54",
    "Q18A61","Q18A62","Q18A63","Q18A64",
    "Q18A71","Q18A72","Q18A73","Q18A74",
    "Q18A81","Q18A82","Q18A83","Q18A84",
    "Q18A91","Q18A92","Q18A93","Q18A94",
    "Q18A101","Q18A102","Q18A103","Q18A104"
];

let utilizador = null;
let dividas = [];
let pagamentos = [];
let pagamentoRejeitar = null;

function kz(valor) {
    return new Intl.NumberFormat("pt-AO", {
        style: "currency",
        currency: "AOA",
        maximumFractionDigits: 0
    }).format(Number(valor || 0));
}

function escapar(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#39;"
    })[c]);
}

function dataPt(valor) {
    if (!valor) return "—";
    if (valor.seconds) return new Date(valor.seconds * 1000).toLocaleString("pt-AO");
    if (valor._seconds) return new Date(valor._seconds * 1000).toLocaleString("pt-AO");
    const data = new Date(valor);
    return Number.isNaN(data.getTime()) ? "—" : data.toLocaleString("pt-AO");
}

function aviso(mensagem, tipo = "info") {
    const el = $("avisoEstado");
    el.textContent = mensagem;
    el.className = `notice ${tipo === "erro" ? "error" : tipo}`;
    el.hidden = false;
}

async function pedido(caminho, opcoes = {}) {
    const token = await utilizador.getIdToken(true);
    const headers = {
        Authorization: `Bearer ${token}`,
        ...(opcoes.headers || {})
    };

    if (opcoes.body && !(opcoes.body instanceof FormData)) {
        headers["Content-Type"] = "application/json";
    }

    const resposta = await fetch(`${BASE}${caminho}`, {
        ...opcoes,
        headers
    });

    if (!resposta.ok) {
        let erro = {};
        try { erro = await resposta.json(); } catch {}
        throw new Error(erro.mensagem || `Erro HTTP ${resposta.status}`);
    }

    const tipo = resposta.headers.get("content-type") || "";
    return tipo.includes("application/json") ? resposta.json() : resposta;
}

function preencherApartamentos() {
    ["apartamento", "apartamentoPagamento"].forEach(id => {
        const select = $(id);
        APARTAMENTOS.forEach(apto => {
            const option = document.createElement("option");
            option.value = apto;
            option.textContent = apto;
            select.appendChild(option);
        });
    });
}

function actualizarDividasPagamento() {
    const apartamento = $("apartamentoPagamento").value;
    const select = $("dividaPagamento");

    select.innerHTML = "";

    if (!apartamento) {
        select.add(new Option("Selecciona primeiro o apartamento", ""));
        select.disabled = true;
        return;
    }

    const disponiveis = dividas.filter(divida =>
        String(divida.apartamento || "") === apartamento &&
        Number(divida.saldo) > 0
    );

    if (disponiveis.length === 0) {
        select.add(new Option("Não existem dívidas em aberto", ""));
        select.disabled = true;
        return;
    }

    select.add(new Option("Seleccionar dívida", ""));

    disponiveis.forEach(divida => {
        const tipo = divida.tipoRegisto === "mensal"
            ? "Mensal"
            : "Acumulada";

        const saldo = new Intl.NumberFormat("pt-AO", {
            maximumFractionDigits: 0
        }).format(Number(divida.saldo) || 0);

        const option = new Option(
            `${tipo} — Saldo: ${saldo} Kz`,
            divida.id
        );

        select.add(option);
    });

    select.disabled = false;
}



function actualizarTipoRegisto() {
    const mensal = $("tipoRegisto").value === "mensal";
    $("campoValor").hidden = mensal;
    $("valor").required = !mensal;
    $("areaMeses").hidden = !mensal;
    $("valor").disabled = mensal;
    $("listaMeses").querySelectorAll("input").forEach(input => {
        input.required = mensal;
    });
}

function adicionarMes() {
    const linha = document.createElement("div");
    linha.className = "month-row";
    linha.innerHTML = `
        <label>Mês
            <input class="month-period" type="month" required>
        </label>
        <label>Valor (Kz)
            <input class="month-value" type="number" min="1" step="1" required>
        </label>
        <label class="month-description">Descrição
            <input class="month-note" type="text" maxlength="200">
        </label>
        <button type="button" class="btn btn-danger btn-small remover-mes" aria-label="Remover mês">
            <i class="fas fa-trash"></i>
        </button>`;
    $("listaMeses").appendChild(linha);
    linha.querySelector(".remover-mes").addEventListener("click", () => {
        linha.remove();
        calcularTotalMeses();
    });
    linha.querySelectorAll("input").forEach(input =>
        input.addEventListener("input", calcularTotalMeses)
    );
}

function calcularTotalMeses() {
    const total = [...document.querySelectorAll(".month-value")]
        .reduce((soma, input) => soma + (Number(input.value) || 0), 0);
    $("totalMeses").textContent = kz(total);
}

function estadoLabel(estado) {
    return ({
        em_aberto: "Em aberto",
        parcialmente_paga: "Parcialmente paga",
        paga: "Paga",
        em_validacao: "Em validação",
        aprovado: "Aprovado",
        rejeitado: "Rejeitado"
    })[estado] || estado || "—";
}

function renderDividas() {
    const pesquisa = $("pesquisaDividas").value.trim().toUpperCase();
    const filtradas = dividas.filter(d =>
        String(d.apartamento || "").toUpperCase().includes(pesquisa)
    );

    $("listaDividas").innerHTML = filtradas.length ? filtradas.map(d => `
        <tr>
            <td><strong>${escapar(d.apartamento)}</strong></td>
            <td>${d.tipoRegisto === "mensal" ? "Mensal" : "Acumulada"}</td>
            <td>${kz(d.valorOriginal)}</td>
            <td>${kz(d.valorPago)}</td>
            <td><strong>${kz(d.saldo)}</strong></td>
            <td><span class="status ${escapar(d.estado)}">${escapar(estadoLabel(d.estado))}</span></td>
        </tr>
    `).join("") : `<tr><td colspan="6" class="empty">Nenhuma dívida encontrada.</td></tr>`;

    $("totalDividas").textContent = dividas.length;
    $("totalAbertas").textContent = dividas.filter(d => d.estado !== "paga").length;
    $("totalPagas").textContent = dividas.filter(d => d.estado === "paga").length;
    $("saldoTotal").textContent = kz(dividas.reduce((s, d) => s + Number(d.saldo || 0), 0));
}

function renderPagamentos() {
    const filtro = $("filtroPagamento").value;
    const lista = pagamentos.filter(p => filtro === "todos" || p.estado === filtro);

    $("listaPagamentos").innerHTML = lista.length ? lista.map(p => {
        const origem = p.origem === "administrativo" ? "Administração" : "Morador";
        const comprovativo = Boolean(p.comprovativo?.key);
        const podeValidar = p.estado === "em_validacao" && comprovativo;

        return `<tr>
            <td>${escapar(p.apartamento)}</td>
            <td>${escapar(p.referencia)}</td>
            <td>${origem}</td>
            <td>${kz(p.valor)}</td>
            <td>${dataPt(p.criadoEm)}</td>
            <td><span class="status ${escapar(p.estado)}">${escapar(estadoLabel(p.estado))}</span></td>
            <td><div class="action-group">
                ${comprovativo ? `<button class="btn btn-secondary btn-small" data-acao="comprovativo" data-id="${escapar(p.id)}">Ver comprovativo</button>` : ""}
                ${podeValidar ? `<button class="btn btn-primary btn-small" data-acao="aprovar" data-id="${escapar(p.id)}">Aprovar</button>
                <button class="btn btn-danger btn-small" data-acao="rejeitar" data-id="${escapar(p.id)}">Rejeitar</button>` : ""}
            </div></td>
        </tr>`;
    }).join("") : `<tr><td colspan="7" class="empty">Não existem pagamentos neste estado.</td></tr>`;
}

async function carregarDados() {
    $("actualizarBtn").disabled = true;
    try {
        const [resultadoDividas, resultadoPagamentos] = await Promise.all([
            pedido(""),
            pedido("/pagamentos")
        ]);
        dividas = resultadoDividas.dividas || [];
        pagamentos = resultadoPagamentos.pagamentos || [];
        renderDividas();
        renderPagamentos();
        aviso("Informação actualizada.", "success");
    } finally {
        $("actualizarBtn").disabled = false;
    }
}

async function criarDivida(evento) {
    evento.preventDefault();

    const tipoRegisto = $("tipoRegisto").value;
    const dados = {
        apartamento: $("apartamento").value,
        tipoRegisto,
        descricao: $("descricao").value.trim()
    };

    if (tipoRegisto === "acumulada") {
        dados.valor = Number($("valor").value);
    } else {
        dados.meses = [...$("listaMeses").querySelectorAll(".month-row")].map(linha => ({
            periodo: linha.querySelector(".month-period").value,
            valor: Number(linha.querySelector(".month-value").value),
            descricao: linha.querySelector(".month-note").value.trim()
        }));
    }

    if (!dados.apartamento) {
        aviso("Selecciona um apartamento.", "erro");
        return;
    }

    const botao = $("guardarDivida");
    botao.disabled = true;

    try {
        const resultado = await pedido("", {
            method: "POST",
            body: JSON.stringify(dados)
        });
        aviso(resultado.mensagem || "Dívida registada.", "success");
        $("formDivida").reset();
        $("listaMeses").innerHTML = "";
        adicionarMes();
        actualizarTipoRegisto();
        await carregarDados();
    } catch (erro) {
        aviso(erro.message, "erro");
    } finally {
        botao.disabled = false;
    }
}

async function registarPagamentoAdmin(evento) {
    evento.preventDefault();

    const dados = {
        apartamento: $("apartamentoPagamento").value,
        dividaId: $("dividaPagamento").value,
        valor: Number($("valorPagamento").value),
        referencia: $("referenciaPagamento").value.trim(),
        observacao: $("observacaoPagamento").value.trim()
    };

    if (!dados.apartamento || !dados.dividaId) {
        aviso("Selecciona o apartamento e a dívida que pretendes liquidar.", "erro");
        return;
    }

    const dividaSelecionada = dividas.find(divida =>
        divida.id === dados.dividaId &&
        divida.apartamento === dados.apartamento
    );

    if (!dividaSelecionada) {
        aviso("A dívida seleccionada não pertence ao apartamento indicado.", "erro");
        return;
    }

    if (dados.valor > Number(dividaSelecionada.saldo)) {
        aviso("O valor recebido não pode ser superior ao saldo da dívida.", "erro");
        return;
    }

    try {
        const resultado = await pedido("/pagamentos/administrativo", {
            method: "POST",
            body: JSON.stringify(dados)
        });

        aviso(resultado.mensagem || "Pagamento registado.", "success");

        $("formPagamentoAdmin").reset();
        actualizarDividasPagamento();

        await carregarDados();
    } catch (erro) {
        aviso(erro.message, "erro");
    }
}

async function abrirComprovativo(id) {
    const token = await utilizador.getIdToken(true);
    const resposta = await fetch(
        `${BASE}/pagamentos/${encodeURIComponent(id)}/comprovativo`,
        { headers: { Authorization: `Bearer ${token}` } }
    );

    if (!resposta.ok) {
        let erro = {};
        try { erro = await resposta.json(); } catch {}
        throw new Error(erro.mensagem || "Não foi possível abrir o comprovativo.");
    }

    const blob = await resposta.blob();
    const url = URL.createObjectURL(blob);
    const janela = window.open(url, "_blank");

    if (!janela) {
        URL.revokeObjectURL(url);
        throw new Error("O navegador bloqueou a abertura do comprovativo.");
    }

    janela.addEventListener("beforeunload", () => URL.revokeObjectURL(url));
}

async function aprovarPagamento(id) {
    if (!confirm("Confirmas a aprovação deste pagamento?")) return;

    const resultado = await pedido(`/pagamentos/${encodeURIComponent(id)}/aprovar`, {
        method: "PATCH"
    });
    aviso(resultado.mensagem || "Pagamento aprovado.", "success");
    await carregarDados();
}

function rejeitarPagamento(id) {
    pagamentoRejeitar = id;
    $("justificativa").value = "";
    $("dialogRejeitar").showModal();
}

async function confirmarRejeicao(evento) {
    evento.preventDefault();
    if (!pagamentoRejeitar) return;

    try {
        const resultado = await pedido(
            `/pagamentos/${encodeURIComponent(pagamentoRejeitar)}/rejeitar`,
            {
                method: "PATCH",
                body: JSON.stringify({ justificativa: $("justificativa").value.trim() })
            }
        );
        $("dialogRejeitar").close();
        pagamentoRejeitar = null;
        aviso(resultado.mensagem || "Pagamento rejeitado.", "success");
        await carregarDados();
    } catch (erro) {
        aviso(erro.message, "erro");
    }
}

function configurarEventos() {
    $("formDivida").addEventListener("submit", criarDivida);
    $("formPagamentoAdmin").addEventListener("submit", registarPagamentoAdmin);
    $("apartamentoPagamento").addEventListener("change", actualizarDividasPagamento);
    $("apartamentoPagamento").addEventListener("change", actualizarDividasPagamento);
    $("tipoRegisto").addEventListener("change", actualizarTipoRegisto);
    $("adicionarMes").addEventListener("click", adicionarMes);
    $("pesquisaDividas").addEventListener("input", renderDividas);
    $("filtroPagamento").addEventListener("change", renderPagamentos);
    $("actualizarBtn").addEventListener("click", () =>
        carregarDados().catch(erro => aviso(erro.message, "erro"))
    );
    $("formRejeitar").addEventListener("submit", confirmarRejeicao);
    $("cancelarRejeicao").addEventListener("click", () => $("dialogRejeitar").close());

    $("listaPagamentos").addEventListener("click", async evento => {
        const botao = evento.target.closest("button[data-acao]");
        if (!botao) return;

        const { acao, id } = botao.dataset;
        botao.disabled = true;

        try {
            if (acao === "comprovativo") await abrirComprovativo(id);
            if (acao === "aprovar") await aprovarPagamento(id);
            if (acao === "rejeitar") rejeitarPagamento(id);
        } catch (erro) {
            aviso(erro.message, "erro");
        } finally {
            botao.disabled = false;
        }
    });

    $("logoutBtn").addEventListener("click", async () => {
        await signOut(auth);
        window.location.href = "/";
    });

    $("menuToggle").addEventListener("click", () => {
        const aberto = $("sidebar").classList.toggle("open");
        $("menuToggle").setAttribute("aria-expanded", String(aberto));
        $("sidebarOverlay").classList.toggle("visible", aberto);
    });

    $("sidebarOverlay").addEventListener("click", () => {
        $("sidebar").classList.remove("open");
        $("sidebarOverlay").classList.remove("visible");
        $("menuToggle").setAttribute("aria-expanded", "false");
    });
}

async function iniciar(user) {
    utilizador = user;

    const token = await user.getIdTokenResult(true);
    const tokenEstado = await user.getIdToken(true);
    const respostaHTTP = await fetch(`${API_BASE}/estado`, {
        headers: {
            Authorization: `Bearer ${tokenEstado}`
        }
    });

    if (!respostaHTTP.ok) {
        let erroEstado = {};
        try { erroEstado = await respostaHTTP.json(); } catch {}
        throw new Error(erroEstado.mensagem || `Erro ao consultar estado: HTTP ${respostaHTTP.status}`);
    }

    const resposta = await respostaHTTP.json();
    const perfil = resposta.utilizador || resposta.perfil || {};
    const role = token.claims.role || perfil.role || resposta.role;

    if (!["admin", "super_admin"].includes(role)) {
        throw new Error("Acesso reservado à Administração.");
    }

    if (perfil.ativo === false || perfil.activo === false) {
        throw new Error("Esta conta encontra-se desactivada.");
    }

    if (
        token.claims.mustChangePassword === true ||
        perfil.deveAlterarPassword === true
    ) {
        window.location.replace("/src/pages/alterar-password.html");
        return;
    }

    preencherApartamentos();
    configurarEventos();
    adicionarMes();
    actualizarTipoRegisto();
    await carregarDados();
}

onAuthStateChanged(auth, user => {
    if (!user) {
        window.location.replace("/");
        return;
    }

    iniciar(user).catch(erro => {
        console.error("Erro no módulo de dívidas anteriores:", erro);
        aviso(erro.message || "Não foi possível iniciar a página.", "erro");
    });
});