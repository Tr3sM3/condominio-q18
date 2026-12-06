import { API_BASE as API } from "./api-config.js";

import { auth } from "../firebase/config.js";
import { signOut, onAuthStateChanged } from "firebase/auth";

const elementos = {
    formularioPanel: document.getElementById("formularioPanel"),
    form: document.getElementById("formDespesa"),
    tabela: document.getElementById("tabelaDespesas"),
    mensagem: document.getElementById("mensagemEstado"),
    pesquisa: document.getElementById("pesquisa"),
    filtroEstado: document.getElementById("filtroEstado"),
    filtroCategoria: document.getElementById("filtroCategoria"),
    filtroPeriodo: document.getElementById("filtroPeriodo"),
    btnGuardar: document.getElementById("btnGuardar")
};

let despesas = [];
let utilizadorActual = null;
let perfilActual = null;

const moeda = valor => new Intl.NumberFormat("pt-AO", {
    maximumFractionDigits: 0
}).format(Number(valor) || 0) + " Kz";

const escapar = valor => String(valor ?? "").replace(/[&<>"']/g, caracter => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
}[caracter]));

function dataLocal(data) {
    if (!data) return "—";
    const valor = typeof data === "string" ? data : data?.toDate?.()?.toISOString();
    if (!valor) return "—";
    const dataObj = new Date(valor);
    return Number.isNaN(dataObj.getTime())
        ? "—"
        : dataObj.toLocaleDateString("pt-AO");
}

function obterDataISO(data) {
    if (!data) return "";
    if (typeof data === "string") return data.slice(0, 10);
    if (data?.toDate) return data.toDate().toISOString().slice(0, 10);
    return "";
}

function normalizarEstado(estado) {
    return String(estado || "").toLowerCase().trim();
}

function estadoHTML(estado) {
    const valor = normalizarEstado(estado);
    const classe = valor === "aprovado" ? "approved"
        : valor === "rejeitado" ? "rejected" : "pending";
    const texto = valor === "aprovado" ? "Aprovada"
        : valor === "rejeitado" ? "Rejeitada" : "Pendente";

    return `<span class="status ${classe}">${texto}</span>`;
}

async function obterToken() {
    if (!auth.currentUser) {
        throw new Error("A sessão expirou. Inicia sessão novamente.");
    }
    return auth.currentUser.getIdToken();
}

async function pedidoAPI(caminho = "", opcoes = {}) {
    const token = await obterToken();
    const cabecalhos = {
        Authorization: `Bearer ${token}`,
        ...(opcoes.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...opcoes.headers
    };

    const resposta = await fetch(`${API}${caminho}`, {
        ...opcoes,
        headers: cabecalhos
    });

    const dados = await resposta.json().catch(() => ({}));

    if (!resposta.ok || dados.sucesso === false) {
        throw new Error(dados.mensagem || dados.erro || `Erro HTTP ${resposta.status}`);
    }

    return dados;
}

function mostrarMensagem(texto, tipo = "info") {
    elementos.mensagem.textContent = texto;
    elementos.mensagem.className = `message ${tipo}`;
    elementos.mensagem.classList.remove("hidden");
    elementos.mensagem.scrollIntoView({ behavior: "smooth", block: "center" });
}

function limparMensagem() {
    elementos.mensagem.classList.add("hidden");
}

function abrirFormulario() {
    elementos.formularioPanel.classList.add("visible");
    elementos.formularioPanel.scrollIntoView({ behavior: "smooth" });
}

function fecharFormulario() {
    elementos.formularioPanel.classList.remove("visible");
    elementos.form.reset();
    document.getElementById("dataDespesa").value =
        new Date().toISOString().slice(0, 10);
}

function obterNomeUtilizador() {
    return perfilActual?.nome || utilizadorActual?.displayName ||
        utilizadorActual?.email || "Utilizador";
}

function actualizarIndicadores() {
    const aprovadas = despesas.filter(d => normalizarEstado(d.estado) === "aprovado");
    const pendentes = despesas.filter(d => normalizarEstado(d.estado) === "pendente");

    const agora = new Date();
    const mes = agora.getMonth();
    const ano = agora.getFullYear();

    const despesasMes = aprovadas.filter(d => {
        const data = new Date(obterDataISO(d.dataDespesa || d.data));
        return !Number.isNaN(data.getTime()) &&
            data.getMonth() === mes && data.getFullYear() === ano;
    });

    const soma = lista => lista.reduce((total, d) => total + Number(d.valor || 0), 0);

    document.getElementById("totalAprovado").textContent = moeda(soma(aprovadas));
    document.getElementById("totalPendente").textContent = moeda(soma(pendentes));
    document.getElementById("quantidadePendente").textContent =
        `${pendentes.length} despesa(s) pendente(s)`;
    document.getElementById("totalMes").textContent = moeda(soma(despesasMes));
    document.getElementById("totalRegistos").textContent = despesas.length;

    document.getElementById("mesActual").textContent =
        agora.toLocaleDateString("pt-AO", { month: "long", year: "numeric" });
}

function obterDespesasFiltradas() {
    const texto = elementos.pesquisa.value.toLowerCase().trim();
    const estado = elementos.filtroEstado.value;
    const categoria = elementos.filtroCategoria.value;
    const periodo = elementos.filtroPeriodo.value;

    return despesas.filter(d => {
        const campos = [
            d.descricao, d.beneficiario, d.fornecedor,
            d.referencia, d.categoria
        ].join(" ").toLowerCase();

        const data = obterDataISO(d.dataDespesa || d.data);
        const correspondeTexto = !texto || campos.includes(texto);
        const correspondeEstado = !estado || normalizarEstado(d.estado) === estado;
        const correspondeCategoria = !categoria || d.categoria === categoria;
        const correspondePeriodo = !periodo || data.startsWith(periodo);

        return correspondeTexto && correspondeEstado &&
            correspondeCategoria && correspondePeriodo;
    });
}

function renderizarTabela() {
    const lista = obterDespesasFiltradas();

    if (!lista.length) {
        elementos.tabela.innerHTML = `
            <tr><td colspan="7" class="empty-state">
                <i class="fa-solid fa-folder-open"></i>
                <strong>Não existem despesas para apresentar.</strong>
                <span>Altera os filtros ou regista uma nova despesa.</span>
            </td></tr>`;
    } else {
        elementos.tabela.innerHTML = lista.map(d => {
            const id = escapar(d.id || d.uid || "");
            const estado = normalizarEstado(d.estado);
            const podeValidar = ["admin", "super_admin"].includes(perfilActual?.role) &&
                estado === "pendente";

            return `
                <tr>
                    <td>
                        <strong>${escapar(d.descricao)}</strong>
                        <small>${escapar(d.beneficiario || d.fornecedor || "Sem fornecedor")}</small>
                    </td>
                    <td>${escapar(d.categoria || "—")}</td>
                    <td>${dataLocal(d.dataDespesa || d.data)}</td>
                    <td class="amount">${moeda(d.valor)}</td>
                    <td>${estadoHTML(d.estado)}</td>
                    <td>${escapar(d.registadoPorNome || d.criadoPorNome || "—")}</td>
                    <td>
                        <div class="action-buttons">
                            <button class="action-btn view" data-acao="ver" data-id="${id}" title="Ver detalhes">
                                <i class="fa-solid fa-eye"></i>
                            </button>
                            ${d.comprovativoUrl ? `
                                <a class="action-btn view" href="${escapar(d.comprovativoUrl)}"
                                   target="_blank" rel="noopener" title="Ver comprovativo">
                                    <i class="fa-solid fa-paperclip"></i>
                                </a>` : ""}
                            ${podeValidar ? `
                                <button class="action-btn approve" data-acao="aprovar" data-id="${id}" title="Aprovar">
                                    <i class="fa-solid fa-check"></i>
                                </button>
                                <button class="action-btn reject" data-acao="rejeitar" data-id="${id}" title="Rejeitar">
                                    <i class="fa-solid fa-xmark"></i>
                                </button>` : ""}
                        </div>
                    </td>
                </tr>`;
        }).join("");
    }

    const total = lista.reduce((soma, d) => soma + Number(d.valor || 0), 0);
    document.getElementById("contadorResultados").textContent =
        `${lista.length} registo(s) apresentado(s)`;
    document.getElementById("somaResultados").textContent =
        `Total apresentado: ${moeda(total)}`;
}

async function carregarPerfil() {
   const dados = await pedidoAPI("/estado");
    perfilActual = dados;
    const elementoNome = document.getElementById("nomeUtilizador");
    const elementoPerfil = document.getElementById("perfilUtilizador");

    if (elementoNome) {
        elementoNome.textContent = obterNomeUtilizador();
    }

    if (elementoPerfil) {
        elementoPerfil.textContent =
            dados.role === "super_admin" ? "Super Administrador" :
            dados.role === "admin" ? "Administrador" : "Morador";
    }

    const eAdmin = ["admin", "super_admin"].includes(dados.role);
    document.getElementById("btnNovaDespesa").classList.toggle("hidden", !eAdmin);
    document.getElementById("formularioPanel").classList.toggle("hidden", !eAdmin);

    if (!eAdmin) {
        document.querySelector(".approval-choice")?.classList.add("hidden");
    }
}

async function carregarDespesas() {
    elementos.tabela.innerHTML =
        `<tr><td colspan="7" class="empty-state">A carregar despesas...</td></tr>`;

    try {
       const dados = await pedidoAPI("/despesas");
        despesas = Array.isArray(dados.despesas) ? dados.despesas : [];
        actualizarIndicadores();
        renderizarTabela();
        limparMensagem();
    } catch (erro) {
        elementos.tabela.innerHTML =
            `<tr><td colspan="7" class="empty-state">Não foi possível carregar as despesas.</td></tr>`;
        mostrarMensagem(erro.message, "error");
    }
}

async function submeterDespesa(evento) {
    evento.preventDefault();
    limparMensagem();

    const ficheiro = document.getElementById("comprovativo").files[0];

    if (ficheiro && ficheiro.size > 5 * 1024 * 1024) {
        mostrarMensagem("O comprovativo não pode exceder 5 MB.", "error");
        return;
    }

    const modelo = document.querySelector('input[name="modeloRegisto"]:checked')?.value;
    const dados = {
        descricao: document.getElementById("descricao").value.trim(),
        categoria: document.getElementById("categoria").value,
        valor: Number(document.getElementById("valor").value),
        dataDespesa: document.getElementById("dataDespesa").value,
        beneficiario: document.getElementById("beneficiario").value.trim(),
        referencia: document.getElementById("referencia").value.trim(),
        observacoes: document.getElementById("observacoes").value.trim(),
        modeloRegisto: modelo
    };

    if (!dados.descricao || !dados.categoria || !dados.dataDespesa ||
        !Number.isFinite(dados.valor) || dados.valor <= 0) {
        mostrarMensagem("Preenche correctamente todos os campos obrigatórios.", "error");
        return;
    }

   if (ficheiro) {
    mostrarMensagem(
        "O comprovativo ainda não está disponível para envio. A despesa será registada sem anexo.",
        "info"
    );
}

    elementos.btnGuardar.disabled = true;
    elementos.btnGuardar.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> A registar...';

    try {
       await pedidoAPI("/despesas", {
    method: "POST",
    body: JSON.stringify(dados)
});
        mostrarMensagem(
            modelo === "directo"
                ? "Despesa registada. A aprovação directa foi solicitada."
                : "Despesa registada e enviada para validação.",
            "success"
        );
        fecharFormulario();
        await carregarDespesas();
    } catch (erro) {
        mostrarMensagem(erro.message, "error");
    } finally {
        elementos.btnGuardar.disabled = false;
        elementos.btnGuardar.innerHTML =
            '<i class="fa-solid fa-floppy-disk"></i> Registar despesa';
    }
}

function mostrarDetalhes(id) {
    const d = despesas.find(item => String(item.id || item.uid) === String(id));
    if (!d) return;

    document.getElementById("conteudoDetalhes").innerHTML = `
        <div class="detail-grid">
            <div><small>Descrição</small><strong>${escapar(d.descricao)}</strong></div>
            <div><small>Categoria</small><strong>${escapar(d.categoria)}</strong></div>
            <div><small>Valor</small><strong>${moeda(d.valor)}</strong></div>
            <div><small>Data da despesa</small><strong>${dataLocal(d.dataDespesa || d.data)}</strong></div>
            <div><small>Fornecedor / Beneficiário</small><strong>${escapar(d.beneficiario || d.fornecedor || "—")}</strong></div>
            <div><small>Referência</small><strong>${escapar(d.referencia || "—")}</strong></div>
            <div><small>Estado</small>${estadoHTML(d.estado)}</div>
            <div><small>Registado por</small><strong>${escapar(d.registadoPorNome || d.criadoPorNome || "—")}</strong></div>
            <div class="detail-wide"><small>Observações</small><p>${escapar(d.observacoes || "Sem observações.")}</p></div>
            ${d.motivoRejeicao ? `<div class="detail-wide"><small>Motivo da rejeição</small><p>${escapar(d.motivoRejeicao)}</p></div>` : ""}
            ${d.comprovativoUrl ? `<div class="detail-wide"><a href="${escapar(d.comprovativoUrl)}" target="_blank" rel="noopener" class="btn-outline">Ver comprovativo</a></div>` : ""}
        </div>`;

    document.getElementById("modalDetalhes").classList.remove("hidden");
}

async function executarAcao(id, acao) {
    const despesa = despesas.find(d => String(d.id || d.uid) === String(id));
    if (!despesa) return;

    let motivo = "";
    if (acao === "rejeitar") {
        motivo = prompt("Indica o motivo da rejeição:");
        if (motivo === null) return;
        motivo = motivo.trim();
        if (motivo.length < 3) {
            mostrarMensagem("Indica um motivo de rejeição com pelo menos 3 caracteres.", "error");
            return;
        }
    } else if (!confirm(`Confirmas a aprovação da despesa "${despesa.descricao}"?`)) {
        return;
    }

    try {
   await pedidoAPI(`/despesas/${encodeURIComponent(id)}/${acao}`, {
            method: "PATCH",
            body: JSON.stringify(acao === "rejeitar" ? { motivo } : {})
        });
        mostrarMensagem(
            acao === "aprovar" ? "Despesa aprovada com sucesso." : "Despesa rejeitada.",
            "success"
        );
        await carregarDespesas();
    } catch (erro) {
        mostrarMensagem(erro.message, "error");
    }
}

function configurarEventos() {
    document.getElementById("btnNovaDespesa").addEventListener("click", abrirFormulario);
    document.getElementById("btnFecharFormulario").addEventListener("click", fecharFormulario);
    document.getElementById("btnCancelar").addEventListener("click", fecharFormulario);
    document.getElementById("btnActualizar").addEventListener("click", carregarDespesas);
    elementos.form.addEventListener("submit", submeterDespesa);

    [elementos.pesquisa, elementos.filtroEstado, elementos.filtroCategoria,
        elementos.filtroPeriodo].forEach(elemento => {
        elemento.addEventListener("input", renderizarTabela);
        elemento.addEventListener("change", renderizarTabela);
    });

    elementos.tabela.addEventListener("click", evento => {
        const botao = evento.target.closest("[data-acao]");
        if (!botao) return;

        const { acao, id } = botao.dataset;
        if (acao === "ver") mostrarDetalhes(id);
        else executarAcao(id, acao);
    });

    document.getElementById("btnFecharModal").addEventListener("click", () => {
        document.getElementById("modalDetalhes").classList.add("hidden");
    });

    document.getElementById("modalDetalhes").addEventListener("click", evento => {
        if (evento.target.id === "modalDetalhes") {
            evento.currentTarget.classList.add("hidden");
        }
    });

    document.getElementById("btnMenu").addEventListener("click", () => {
        document.getElementById("sidebar").classList.toggle("open");
    });

    document.getElementById("logoutBtn").addEventListener("click", async () => {
        if (!confirm("Desejas terminar a sessão?")) return;
        await signOut(auth);
        window.location.href = "/";
    });
}

async function iniciar() {
    utilizadorActual = auth.currentUser;

    if (!utilizadorActual) {
        window.location.href = "/";
        return;
    }

    document.getElementById("dataActual").textContent =
        new Date().toLocaleDateString("pt-AO", {
            weekday: "long", day: "2-digit", month: "long", year: "numeric"
        });

    document.getElementById("dataDespesa").value =
        new Date().toISOString().slice(0, 10);

    configurarEventos();

    try {
        await carregarPerfil();
        await carregarDespesas();
    } catch (erro) {
        mostrarMensagem(erro.message, "error");
    }
}

onAuthStateChanged(auth, user => {
    if (!user) {
        window.location.href = "/";
        return;
    }

    utilizadorActual = user;
    iniciar();
});