import { API_BASE } from "./api-config.js";

import { auth, db } from "../firebase/config.js";

import {
    onAuthStateChanged,
    getIdToken,
    getIdTokenResult,
    signOut
} from "firebase/auth";

import {
    doc,
    getDoc
} from "firebase/firestore";

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

/* ==========================================
   CONFIGURAÇÕES
========================================== */


const MESES = [
    "Janeiro", "Fevereiro", "Março", "Abril",
    "Maio", "Junho", "Julho", "Agosto",
    "Setembro", "Outubro", "Novembro", "Dezembro"
];

const QUOTA_MENSAL = 12000;
const PRIMEIRO_PERIODO = "2027-01";

let utilizadorActual = null;
let quotasCarregadas = [];
let configuracao = {};
let envioEmCurso = false;
let paginaInicializada = false;

/* ==========================================
   ELEMENTOS HTML
========================================== */

const elementos = {
    nomeAdministrador: document.getElementById("nomeAdministrador"),

    periodoResumo: document.getElementById("periodoResumo"),
    avisoEstado: document.getElementById("avisoEstado"),

    totalQuotas: document.getElementById("totalQuotas"),
    valorTotal: document.getElementById("valorTotal"),
    valorPago: document.getElementById("valorPago"),
    valorPendente: document.getElementById("valorPendente"),

    filtroPeriodo: document.getElementById("filtroPeriodo"),
    pesquisa: document.getElementById("pesquisaApartamento"),
    filtroEstado: document.getElementById("filtroEstado"),

    tabela: document.getElementById("listaQuotas"),
    contador: document.getElementById("contadorResultados"),

    botaoActualizar: document.getElementById("actualizarBtn"),
    botaoExportar: document.getElementById("exportarBtn"),
    botaoGerar: document.getElementById("gerarQuotasBtn"),

    modal: document.getElementById("modalGerar"),
    periodoGeracao: document.getElementById("periodoGeracao"),
    confirmarGeracao: document.getElementById("confirmarGeracao"),
    cancelarGeracao: document.getElementById("cancelarGeracao"),
    fecharModal: document.getElementById("fecharModal"),
    mensagemGeracao: document.getElementById("mensagemGeracao"),

    logout: document.getElementById("logoutBtn")
};

/* ==========================================
   FUNÇÕES GERAIS
========================================== */

function obterNomeMes(periodo) {
    if (!periodo || !/^\d{4}-\d{2}$/.test(periodo)) {
        return periodo || "—";
    }

    const [ano, mes] = periodo.split("-").map(Number);

    return `${MESES[mes - 1] || "Mês inválido"} ${ano}`;
}

function formatarValor(valor) {
    return new Intl.NumberFormat("pt-AO", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(Number(valor || 0)) + " Kz";
}

function formatarData(data) {
    if (!data) return "—";

    let dataConvertida;

    if (typeof data === "object" && data.seconds) {
        dataConvertida = new Date(data.seconds * 1000);
    } else {
        dataConvertida = new Date(data);
    }

    if (Number.isNaN(dataConvertida.getTime())) {
        return "—";
    }

    return dataConvertida.toLocaleDateString("pt-AO");
}

function escaparHTML(valor) {
    return String(valor ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function normalizarEstado(estado) {
    return String(estado || "")
        .trim()
        .toLowerCase();
}

function calcularSaldo(quota) {
    const valor = Number(quota.valor || 0);
    const pago = Number(quota.valorPago || 0);

    if (quota.saldo !== undefined && quota.saldo !== null) {
        return Math.max(0, Number(quota.saldo) || 0);
    }

    return Math.max(0, valor - pago);
}

function mostrarMensagem(texto, tipo = "info") {
    if (!elementos.avisoEstado) return;

    elementos.avisoEstado.textContent = texto;
    elementos.avisoEstado.className = `notice notice-${tipo}`;
    elementos.avisoEstado.hidden = false;
}

function esconderMensagem() {
    if (elementos.avisoEstado) {
        elementos.avisoEstado.hidden = true;
    }
}

function definirCarregamento(estado) {
    if (elementos.botaoGerar) {
        elementos.botaoGerar.disabled = estado;
        elementos.botaoGerar.textContent = estado
            ? "A processar..."
            : "Gerar quotas";
    }

    if (elementos.botaoActualizar) {
        elementos.botaoActualizar.disabled = estado;
    }

    if (elementos.botaoExportar) {
        elementos.botaoExportar.disabled = estado;
    }

    if (elementos.confirmarGeracao) {
        elementos.confirmarGeracao.disabled = estado;
    }
}

/* ==========================================
   COMUNICAÇÃO COM A API
========================================== */

async function chamarAPI(endpoint, opcoes = {}) {
    if (!utilizadorActual) {
        throw new Error("Sessão não autenticada.");
    }

    const token = await getIdToken(utilizadorActual);

    const resposta = await fetch(`${API_BASE}${endpoint}`, {
        ...opcoes,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            ...(opcoes.headers || {})
        }
    });

    const dados = await resposta.json().catch(() => ({}));

    if (resposta.status === 401) {
        await signOut(auth);
        window.location.replace("../../index.html");
        throw new Error("Sessão expirada.");
    }

    if (resposta.status === 403) {
        throw new Error(
            dados.erro || "Não tens autorização para esta operação."
        );
    }

    if (!resposta.ok) {
        throw new Error(
            dados.erro ||
            dados.mensagem ||
            "Erro ao comunicar com o servidor."
        );
    }

    return dados;
}

/* ==========================================
   VALIDAR ADMINISTRADOR
========================================== */

async function validarAdministrador(utilizador) {
    const resultadoToken = await getIdTokenResult(utilizador, true);

    const perfilRef = doc(db, "utilizadores", utilizador.uid);
    const perfilSnapshot = await getDoc(perfilRef);

    if (!perfilSnapshot.exists()) {
        throw new Error("Perfil do administrador não encontrado.");
    }

    const perfil = perfilSnapshot.data();
    const role = resultadoToken.claims.role || perfil.role;

    if (!["super_admin", "admin"].includes(role)) {
        await signOut(auth);
        window.location.replace("../../index.html");
        return false;
    }

    if (perfil.ativo === false || perfil.activo === false) {
        throw new Error("Esta conta está desactivada.");
    }

    const deveAlterar =
        resultadoToken.claims.mustChangePassword === true ||
        perfil.deveAlterarPassword === true;

    if (deveAlterar) {
        window.location.replace(
            "./alterar-password.html?returnTo=quotas"
        );
        return false;
    }

    if (elementos.nomeAdministrador) {
        elementos.nomeAdministrador.textContent =
            perfil.nome ||
            perfil.nomeCompleto ||
            utilizador.email ||
            "Administrador";
    }

    return true;
}

/* ==========================================
   CONFIGURAÇÃO DAS QUOTAS
========================================== */

async function carregarConfiguracao() {
    try {
        configuracao = await chamarAPI("/quotas/configuracao");

        if (configuracao.quotaMensal) {
            console.info(
                "Quota mensal:",
                formatarValor(configuracao.quotaMensal)
            );
        }

    } catch (erro) {
        console.error("Erro ao carregar configuração:", erro);

        mostrarMensagem(
            "Não foi possível carregar a configuração das quotas.",
            "erro"
        );
    }
}

/* ==========================================
   CARREGAR QUOTAS
========================================== */

async function carregarQuotas() {
    esconderMensagem();

    if (elementos.tabela) {
        elementos.tabela.innerHTML = `
            <tr>
                <td colspan="5" class="table-message">
                    A carregar quotas...
                </td>
            </tr>
        `;
    }

    try {
        const periodo =
            elementos.filtroPeriodo?.value || PRIMEIRO_PERIODO;

        const dados = await chamarAPI(
            `/quotas?periodo=${encodeURIComponent(periodo)}`
        );

        quotasCarregadas = Array.isArray(dados)
            ? dados
            : dados.quotas || [];

        if (elementos.periodoResumo) {
            elementos.periodoResumo.textContent =
                obterNomeMes(periodo);
        }

        actualizarIndicadores();
        apresentarQuotas();

    } catch (erro) {
        console.error("Erro ao carregar quotas:", erro);

        if (elementos.tabela) {
            elementos.tabela.innerHTML = `
                <tr>
                    <td colspan="5" class="table-message">
                        Não foi possível carregar as quotas.
                    </td>
                </tr>
            `;
        }

        mostrarMensagem(erro.message, "erro");
    }
}

/* ==========================================
   INDICADORES FINANCEIROS
========================================== */

function actualizarIndicadores() {
    const total = quotasCarregadas.length;

    const valorTotal = quotasCarregadas.reduce(
        (soma, quota) => soma + Number(quota.valor || 0),
        0
    );

    const valorPago = quotasCarregadas.reduce(
        (soma, quota) => soma + Number(quota.valorPago || 0),
        0
    );

    const valorPendente = quotasCarregadas.reduce(
        (soma, quota) => soma + calcularSaldo(quota),
        0
    );

    if (elementos.totalQuotas) {
        elementos.totalQuotas.textContent = total;
    }

    if (elementos.valorTotal) {
        elementos.valorTotal.textContent = formatarValor(valorTotal);
    }

    if (elementos.valorPago) {
        elementos.valorPago.textContent = formatarValor(valorPago);
    }

    if (elementos.valorPendente) {
        elementos.valorPendente.textContent =
            formatarValor(valorPendente);
    }
}

/* ==========================================
   ESTADOS
========================================== */

function obterClasseEstado(estado) {
    const classes = {
        paga: "estado-paga",
        parcialmente_paga: "estado-parcial",
        pendente: "estado-pendente",
        em_atraso: "estado-atraso",
        em_validacao: "estado-validacao"
    };

    return classes[normalizarEstado(estado)] || "estado-pendente";
}

function obterTextoEstado(estado) {
    const textos = {
        paga: "Paga",
        parcialmente_paga: "Parcialmente paga",
        pendente: "Pendente",
        em_atraso: "Em atraso",
        em_validacao: "Em validação"
    };

    return textos[normalizarEstado(estado)] || estado || "Pendente";
}

/* ==========================================
   APRESENTAR QUOTAS
========================================== */

function apresentarQuotas() {
    if (!elementos.tabela) return;

    const pesquisa = elementos.pesquisa?.value
        .trim()
        .toLowerCase() || "";

    const estadoFiltro = normalizarEstado(
        elementos.filtroEstado?.value || ""
    );

    const filtradas = quotasCarregadas.filter(quota => {
        const apartamento = String(
            quota.apartamento || ""
        ).toLowerCase();

        const estado = normalizarEstado(quota.estado);

        return (
            apartamento.includes(pesquisa) &&
            (!estadoFiltro || estado === estadoFiltro)
        );
    });

    if (elementos.contador) {
        elementos.contador.textContent =
            `${filtradas.length} registos encontrados`;
    }

    if (!filtradas.length) {
        elementos.tabela.innerHTML = `
            <tr>
                <td colspan="5" class="table-message">
                    Não existem quotas para apresentar.
                </td>
            </tr>
        `;
        return;
    }

    elementos.tabela.innerHTML = filtradas.map(quota => {
        const apartamento = escaparHTML(quota.apartamento || "—");
        const periodo = escaparHTML(obterNomeMes(quota.periodo));
        const valor = formatarValor(quota.valor);
        const vencimento = escaparHTML(formatarData(quota.dataVencimento));

        const classe = obterClasseEstado(quota.estado);
        const estado = escaparHTML(obterTextoEstado(quota.estado));

        return `
            <tr>
                <td><strong>${apartamento}</strong></td>
                <td>${periodo}</td>
                <td class="valor-coluna">${valor}</td>
                <td>${vencimento}</td>
                <td>
                    <span class="estado-badge ${classe}">
                        ${estado}
                    </span>
                </td>
            </tr>
        `;
    }).join("");
}

/* ==========================================
   MODAL
========================================== */

function abrirModal() {
    if (!elementos.modal) return;

    if (elementos.periodoGeracao && elementos.filtroPeriodo) {
        elementos.periodoGeracao.value =
            elementos.filtroPeriodo.value || PRIMEIRO_PERIODO;
    }

    if (elementos.mensagemGeracao) {
        elementos.mensagemGeracao.hidden = true;
    }

    elementos.modal.hidden = false;
}

function fecharModal() {
    if (elementos.modal) {
        elementos.modal.hidden = true;
    }
}

/* ==========================================
   GERAR QUOTAS
========================================== */

async function gerarQuotas() {
    if (envioEmCurso) return;

    const periodo = elementos.periodoGeracao?.value;

    if (!periodo || !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)) {
        if (elementos.mensagemGeracao) {
            elementos.mensagemGeracao.textContent =
                "Selecciona um período válido.";
            elementos.mensagemGeracao.className = "notice notice-erro";
            elementos.mensagemGeracao.hidden = false;
        }
        return;
    }

    if (periodo < PRIMEIRO_PERIODO) {
        mostrarMensagem(
            "A geração de quotas começa em Janeiro de 2027.",
            "erro"
        );
        return;
    }

    envioEmCurso = true;
    definirCarregamento(true);

    try {
        const resultado = await chamarAPI("/quotas/gerar", {
            method: "POST",
            body: JSON.stringify({ periodo })
        });

        fecharModal();

        mostrarMensagem(
            `${resultado.mensagem || "Processamento concluído."} ` +
            `Criadas: ${resultado.criadas ?? 0}. ` +
            `Já existentes: ${resultado.existentes ?? 0}.`,
            "sucesso"
        );

        if (elementos.filtroPeriodo) {
            elementos.filtroPeriodo.value = periodo;
        }

        await carregarQuotas();

    } catch (erro) {
        console.error("Erro ao gerar quotas:", erro);

        if (elementos.mensagemGeracao) {
            elementos.mensagemGeracao.textContent = erro.message;
            elementos.mensagemGeracao.className = "notice notice-erro";
            elementos.mensagemGeracao.hidden = false;
        } else {
            mostrarMensagem(erro.message, "erro");
        }

    } finally {
        envioEmCurso = false;
        definirCarregamento(false);
    }
}

/* ==========================================
   EXPORTAR PDF
========================================== */

function exportarPDF() {
    if (!quotasCarregadas.length) {
        mostrarMensagem(
            "Não existem quotas para exportar.",
            "erro"
        );
        return;
    }

    try {
        const periodo =
            elementos.filtroPeriodo?.value || PRIMEIRO_PERIODO;

        const periodoTexto = obterNomeMes(periodo);

        const pdf = new jsPDF({
            orientation: "landscape",
            unit: "mm",
            format: "a4"
        });

        const largura = pdf.internal.pageSize.getWidth();
        const altura = pdf.internal.pageSize.getHeight();

        const totalQuotas = quotasCarregadas.length;

        const valorTotal = quotasCarregadas.reduce(
            (soma, quota) =>
                soma + Number(quota.valor || 0),
            0
        );

        const valorPago = quotasCarregadas.reduce(
            (soma, quota) =>
                soma + Number(quota.valorPago || 0),
            0
        );

        const valorPendente = quotasCarregadas.reduce(
            (soma, quota) =>
                soma + calcularSaldo(quota),
            0
        );

        const formatarPDF = valor =>
            new Intl.NumberFormat("pt-AO", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            }).format(Number(valor || 0)) + " Kz";

        const dataEmissao = new Date().toLocaleDateString("pt-AO");

        /* CABEÇALHO */

        pdf.setFillColor(17, 31, 57);
        pdf.rect(0, 0, largura, 35, "F");

        pdf.setTextColor(255, 255, 255);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(19);

        pdf.text(
            "CONDOMINIO Q18 KILAMBA",
            14,
            15
        );

        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(10);

        pdf.text(
            "RELATORIO DE QUOTAS E COBRANCAS",
            14,
            23
        );

        pdf.setFontSize(9);

        pdf.text(
            `Periodo: ${periodoTexto}`,
            largura - 14,
            15,
            { align: "right" }
        );

        pdf.text(
            `Emissao: ${dataEmissao}`,
            largura - 14,
            23,
            { align: "right" }
        );

        /* RESUMO FINANCEIRO */

        const inicioResumo = 44;
        const espacamento = 5;
        const margem = 14;

        const larguraCard =
            (largura - (margem * 2) - (espacamento * 3)) / 4;

        const indicadores = [
            {
                titulo: "TOTAL DE QUOTAS",
                valor: String(totalQuotas)
            },
            {
                titulo: "VALOR TOTAL",
                valor: formatarPDF(valorTotal)
            },
            {
                titulo: "VALOR RECEBIDO",
                valor: formatarPDF(valorPago)
            },
            {
                titulo: "VALOR PENDENTE",
                valor: formatarPDF(valorPendente)
            }
        ];

        indicadores.forEach((item, indice) => {
            const x = margem +
                indice * (larguraCard + espacamento);

            pdf.setFillColor(245, 247, 250);

            pdf.roundedRect(
                x,
                inicioResumo,
                larguraCard,
                23,
                2,
                2,
                "F"
            );

            pdf.setTextColor(90, 100, 115);
            pdf.setFont("helvetica", "bold");
            pdf.setFontSize(8);

            pdf.text(
                item.titulo,
                x + 4,
                inicioResumo + 7
            );

            pdf.setTextColor(17, 31, 57);
            pdf.setFontSize(11);

            pdf.text(
                item.valor,
                x + 4,
                inicioResumo + 16
            );
        });

        /* TABELA */

        const linhas = quotasCarregadas.map(quota => {
            const valor = Number(quota.valor || 0);
            const pago = Number(quota.valorPago || 0);

            return [
                quota.apartamento || "—",
                obterNomeMes(quota.periodo),
                formatarPDF(valor),
                formatarPDF(pago),
                formatarPDF(calcularSaldo(quota)),
                formatarData(quota.dataVencimento),
                obterTextoEstado(quota.estado)
            ];
        });

        autoTable(pdf, {
            startY: 74,

            head: [[
                "APARTAMENTO",
                "PERIODO",
                "VALOR",
                "VALOR PAGO",
                "SALDO",
                "VENCIMENTO",
                "ESTADO"
            ]],

            body: linhas,

            theme: "grid",

            margin: {
                left: 14,
                right: 14,
                bottom: 18
            },

            styles: {
                font: "helvetica",
                fontSize: 8,
                cellPadding: 3,
                textColor: [45, 55, 72],
                lineColor: [220, 225, 232],
                lineWidth: 0.2
            },

            headStyles: {
                fillColor: [17, 31, 57],
                textColor: [255, 255, 255],
                fontStyle: "bold",
                halign: "center"
            },

            alternateRowStyles: {
                fillColor: [246, 248, 251]
            },

            columnStyles: {
                0: { cellWidth: 29, fontStyle: "bold" },
                1: { cellWidth: 36 },
                2: { cellWidth: 32, halign: "right" },
                3: { cellWidth: 32, halign: "right" },
                4: { cellWidth: 32, halign: "right" },
                5: { cellWidth: 32, halign: "center" },
                6: { cellWidth: 34, halign: "center" }
            },

            didParseCell(data) {
                if (
                    data.section !== "body" ||
                    data.column.index !== 6
                ) {
                    return;
                }

                const estado = normalizarEstado(data.cell.raw);

                if (estado === "paga") {
                    data.cell.styles.textColor = [22, 128, 70];
                } else if (estado === "em_atraso") {
                    data.cell.styles.textColor = [190, 45, 45];
                } else if (estado === "em_validacao") {
                    data.cell.styles.textColor = [180, 120, 20];
                } else {
                    data.cell.styles.textColor = [100, 100, 100];
                }

                data.cell.styles.fontStyle = "bold";
            }
        });

        /* RODAPÉ E NUMERAÇÃO */

        const totalPaginas = pdf.internal.getNumberOfPages();

        for (let pagina = 1; pagina <= totalPaginas; pagina++) {
            pdf.setPage(pagina);

            pdf.setDrawColor(220, 225, 232);

            pdf.line(
                14,
                altura - 12,
                largura - 14,
                altura - 12
            );

            pdf.setFont("helvetica", "normal");
            pdf.setFontSize(8);
            pdf.setTextColor(110, 120, 130);

            pdf.text(
                "CONDOMINIO Q18 KILAMBA | Relatorio de Quotas",
                14,
                altura - 7
            );

            pdf.text(
                `Pagina ${pagina} de ${totalPaginas}`,
                largura - 14,
                altura - 7,
                { align: "right" }
            );
        }

        pdf.save(`Relatorio-Quotas-Q18-${periodo}.pdf`);

        mostrarMensagem(
            "Relatório PDF gerado com sucesso.",
            "sucesso"
        );

    } catch (erro) {
        console.error("Erro ao gerar PDF:", erro);

        mostrarMensagem(
            "Não foi possível gerar o relatório PDF.",
            "erro"
        );
    }
}

/* ==========================================
   MENU RESPONSIVO
========================================== */

function inicializarMenuMobile() {
    const botao = document.getElementById("menuToggle");
    const sidebar = document.querySelector(".sidebar");

    if (!botao || !sidebar) {
        console.error("Menu: botão ou sidebar não encontrados.");
        return;
    }

    let overlay = document.querySelector(".sidebar-overlay");

    if (!overlay) {
        overlay = document.createElement("div");
        overlay.className = "sidebar-overlay";
        document.body.appendChild(overlay);
    }

    function abrirMenu() {
        sidebar.classList.add("active");
        overlay.classList.add("active");
        document.body.classList.add("menu-aberto");

        botao.innerHTML = '<i class="fas fa-times"></i>';
        botao.setAttribute("aria-expanded", "true");
        botao.setAttribute("aria-label", "Fechar menu");
    }

    function fecharMenu() {
        sidebar.classList.remove("active");
        overlay.classList.remove("active");
        document.body.classList.remove("menu-aberto");

        botao.innerHTML = '<i class="fas fa-bars"></i>';
        botao.setAttribute("aria-expanded", "false");
        botao.setAttribute("aria-label", "Abrir menu");
    }

    botao.addEventListener("click", event => {
        event.preventDefault();

        if (sidebar.classList.contains("active")) {
            fecharMenu();
        } else {
            abrirMenu();
        }
    });

    overlay.addEventListener("click", fecharMenu);

    sidebar.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", fecharMenu);
    });

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") fecharMenu();
    });

    window.addEventListener("resize", () => {
        if (window.innerWidth > 768) fecharMenu();
    });

    window.addEventListener("orientationchange", fecharMenu);

    fecharMenu();
}

/* ==========================================
   EVENTOS
========================================== */

elementos.filtroPeriodo?.addEventListener(
    "change",
    carregarQuotas
);

elementos.pesquisa?.addEventListener(
    "input",
    apresentarQuotas
);

elementos.filtroEstado?.addEventListener(
    "change",
    apresentarQuotas
);

elementos.botaoActualizar?.addEventListener(
    "click",
    carregarQuotas
);

elementos.botaoExportar?.addEventListener(
    "click",
    exportarPDF
);

elementos.botaoGerar?.addEventListener(
    "click",
    abrirModal
);

elementos.confirmarGeracao?.addEventListener(
    "click",
    gerarQuotas
);

elementos.cancelarGeracao?.addEventListener(
    "click",
    fecharModal
);

elementos.fecharModal?.addEventListener(
    "click",
    fecharModal
);

elementos.modal?.addEventListener("click", event => {
    if (event.target === elementos.modal) {
        fecharModal();
    }
});

elementos.logout?.addEventListener("click", async () => {
    try {
        await signOut(auth);
        window.location.replace("../../index.html");
    } catch (erro) {
        console.error("Erro ao terminar sessão:", erro);

        mostrarMensagem(
            "Não foi possível terminar a sessão.",
            "erro"
        );
    }
});

/* ==========================================
   INICIALIZAÇÃO
========================================== */

inicializarMenuMobile();

async function iniciarPagina() {
    if (paginaInicializada) return;

    paginaInicializada = true;

    if (elementos.filtroPeriodo && !elementos.filtroPeriodo.value) {
        elementos.filtroPeriodo.value = PRIMEIRO_PERIODO;
    }

    if (elementos.periodoGeracao && !elementos.periodoGeracao.value) {
        elementos.periodoGeracao.value = PRIMEIRO_PERIODO;
    }

    await carregarConfiguracao();
    await carregarQuotas();
}

onAuthStateChanged(auth, async utilizador => {
    if (!utilizador) {
        window.location.replace("../../index.html");
        return;
    }

    utilizadorActual = utilizador;

    try {
        const autorizado = await validarAdministrador(utilizador);

        if (!autorizado) return;

        await iniciarPagina();

    } catch (erro) {
        console.error("Erro ao iniciar quotas:", erro);

        mostrarMensagem(
            erro.message || "Não foi possível iniciar a página.",
            "erro"
        );
    }
});
