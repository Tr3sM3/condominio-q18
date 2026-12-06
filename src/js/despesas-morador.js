import { API_BASE } from "./api-config.js";
import { auth } from "../firebase/config.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

const $ = (id) => document.getElementById(id);

let despesas = [];
let perfil = null;

function mostrarErro(mensagem) {
    const elemento = $("mensagemErro");
    elemento.textContent = mensagem;
    elemento.style.display = "block";
}

function esconderErro() {
    $("mensagemErro").textContent = "";
    $("mensagemErro").style.display = "none";
}

async function api(caminho) {
    if (!auth.currentUser) {
        throw new Error("A sessão terminou. Inicia sessão novamente.");
    }

    const token = await auth.currentUser.getIdToken(true);

    const resposta = await fetch(`${API_BASE}${caminho}`, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        }
    });

    const texto = await resposta.text();
    let dados = {};

    try {
        dados = texto ? JSON.parse(texto) : {};
    } catch {
        throw new Error("O servidor devolveu uma resposta inválida.");
    }

    if (!resposta.ok || dados.sucesso === false) {
        throw new Error(
            dados.mensagem ||
            dados.erro ||
            `Erro ${resposta.status} ao consultar os dados.`
        );
    }

    return dados;
}

function converterData(valor) {
    if (!valor) return null;

    if (valor instanceof Date) return valor;

    if (typeof valor === "object") {
        const segundos = valor.seconds ?? valor._seconds;

        if (typeof segundos === "number") {
            return new Date(segundos * 1000);
        }

        if (typeof valor.toDate === "function") {
            return valor.toDate();
        }
    }

    const data = new Date(valor);
    return Number.isNaN(data.getTime()) ? null : data;
}

function dataISO(valor) {
    const data = converterData(valor);
    if (!data) return "";

    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");

    return `${ano}-${mes}`;
}

function formatarData(valor) {
    const data = converterData(valor);

    return data
        ? data.toLocaleDateString("pt-PT")
        : "—";
}

function formatarValor(valor) {
    const numero = Number(valor || 0);

    return `${numero.toLocaleString("pt-PT", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    })} Kz`;
}

function escapar(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caractere => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[caractere]);
}

function obterMesActual() {
    const agora = new Date();
    return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}`;
}

function preencherFiltros() {
    const categorias = [...new Set(
        despesas.map(d => String(d.categoria || "").trim()).filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, "pt"));

    const meses = [...new Set(
        despesas.map(d => dataISO(d.dataDespesa)).filter(Boolean)
    )].sort().reverse();

    $("filtroCategoria").innerHTML =
        '<option value="">Todas as categorias</option>' +
        categorias.map(c =>
            `<option value="${escapar(c)}">${escapar(c)}</option>`
        ).join("");

    $("filtroPeriodo").innerHTML =
        '<option value="">Todos os meses</option>' +
        meses.map(m => {
            const [ano, mes] = m.split("-");
            const nome = new Date(Number(ano), Number(mes) - 1, 1)
                .toLocaleDateString("pt-PT", { month: "long", year: "numeric" });

            return `<option value="${m}">${escapar(nome)}</option>`;
        }).join("");
}

function actualizarResumo() {
    const total = despesas.reduce((soma, d) => soma + Number(d.valor || 0), 0);
    const mesActual = despesas
        .filter(d => dataISO(d.dataDespesa) === obterMesActual())
        .reduce((soma, d) => soma + Number(d.valor || 0), 0);

    $("totalGeral").textContent = formatarValor(total);
    $("totalMes").textContent = formatarValor(mesActual);
    $("totalRegistos").textContent = despesas.length.toLocaleString("pt-PT");
}

function obterDespesasFiltradas() {
    const pesquisa = $("pesquisa").value.trim().toLocaleLowerCase("pt");
    const categoria = $("filtroCategoria").value;
    const periodo = $("filtroPeriodo").value;

    return despesas.filter(d => {
        const texto = [
            d.descricao,
            d.beneficiario,
            d.referencia,
            d.observacoes
        ].join(" ").toLocaleLowerCase("pt");

        return (!pesquisa || texto.includes(pesquisa)) &&
            (!categoria || d.categoria === categoria) &&
            (!periodo || dataISO(d.dataDespesa) === periodo);
    });
}

function renderizarTabela() {
    const lista = obterDespesasFiltradas();
    const corpo = $("tabelaDespesas");

    if (!lista.length) {
        corpo.innerHTML = `
            <tr>
                <td colspan="7" class="estado-tabela">
                    <i class="fa-regular fa-folder-open"></i>
                    <strong>Nenhuma despesa encontrada</strong>
                    <span>Não existem registos aprovados para os filtros seleccionados.</span>
                </td>
            </tr>`;
    } else {
        corpo.innerHTML = lista.map(d => {
            const comprovativo = d.comprovativoUrl
                ? `<a class="link-comprovativo" href="${escapar(d.comprovativoUrl)}" target="_blank" rel="noopener noreferrer">
                       <i class="fa-solid fa-arrow-up-right-from-square"></i> Consultar
                   </a>`
                : '<span class="sem-comprovativo">Não disponível</span>';

            return `
                <tr>
                    <td>${escapar(formatarData(d.dataDespesa))}</td>
                    <td class="descricao-celula">${escapar(d.descricao || "—")}</td>
                    <td><span class="categoria-tag">${escapar(d.categoria || "—")}</span></td>
                    <td>${escapar(d.beneficiario || "—")}</td>
                    <td>${escapar(d.referencia || "—")}</td>
                    <td class="valor-col">${escapar(formatarValor(d.valor))}</td>
                    <td>${comprovativo}</td>
                </tr>`;
        }).join("");
    }

    const soma = lista.reduce((total, d) => total + Number(d.valor || 0), 0);

    $("contadorResultados").textContent =
        `${lista.length.toLocaleString("pt-PT")} registo(s)`;

    $("somaResultados").textContent =
        `Total apresentado: ${formatarValor(soma)}`;
}

async function carregarDespesas() {
    esconderErro();
    $("tabelaDespesas").innerHTML =
        '<tr><td colspan="7" class="estado-tabela">A actualizar...</td></tr>';

    try {
        const dados = await api("/despesas");

        // O backend já filtra os moradores para devolver apenas aprovadas.
        despesas = Array.isArray(dados.despesas)
            ? dados.despesas.filter(d => d.estado === "aprovado")
            : [];

        preencherFiltros();
        actualizarResumo();
        renderizarTabela();
    } catch (erro) {
        console.error("Erro ao carregar despesas:", erro);
        mostrarErro(erro.message);
        $("tabelaDespesas").innerHTML =
            '<tr><td colspan="7" class="estado-tabela">Não foi possível carregar as despesas.</td></tr>';
    }
}

async function carregarPerfil() {
    const dados = await api("/estado");
    perfil = dados.utilizador || dados.perfil || {};

    $("nomeTopo").textContent = perfil.nome || "Morador";
    $("apartamentoTopo").textContent = perfil.apartamento || "Apartamento";
}

function configurarMenu() {
    const sidebar = $("sidebar");
    const botao = $("menuToggle");

    if (!sidebar || !botao) return;

    let overlay = document.querySelector(".sidebar-overlay");

    if (!overlay) {
        overlay = document.createElement("div");
        overlay.className = "sidebar-overlay";
        document.body.appendChild(overlay);
    }

    const fechar = () => {
        sidebar.classList.remove("open");
        overlay.classList.remove("visible");
        document.body.classList.remove("menu-aberto");
    };

    botao.addEventListener("click", () => {
        sidebar.classList.toggle("open");
        overlay.classList.toggle("visible");
        document.body.classList.toggle("menu-aberto");
    });

    overlay.addEventListener("click", fechar);

    sidebar.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", fechar);
    });
}

function configurarEventos() {
    $("pesquisa").addEventListener("input", renderizarTabela);
    $("filtroCategoria").addEventListener("change", renderizarTabela);
    $("filtroPeriodo").addEventListener("change", renderizarTabela);
    $("btnActualizar").addEventListener("click", carregarDespesas);

    $("logoutBtn").addEventListener("click", async () => {
        await signOut(auth);
        window.location.href = "/";
    });
}

async function iniciar(user) {
    try {
        const token = await user.getIdTokenResult(true);

        if (token.claims.role !== "resident") {
            window.location.href = "/src/pages/admin.html";
            return;
        }

        await carregarPerfil();

        const deveAlterar =
            token.claims.mustChangePassword === true ||
            perfil.deveAlterarPassword === true;

        if (deveAlterar) {
            window.location.href = "/src/pages/alterar-password.html";
            return;
        }

        if (perfil.ativo !== true) {
            await signOut(auth);
            window.location.href = "/";
            return;
        }

        await carregarDespesas();
    } catch (erro) {
        console.error(erro);
        mostrarErro(erro.message);
    }
}

configurarMenu();
configurarEventos();

onAuthStateChanged(auth, user => {
    if (!user) {
        window.location.href = "/";
        return;
    }

    iniciar(user);
});
