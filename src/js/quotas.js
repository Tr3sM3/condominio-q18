
import { auth } from "../firebase/config.js";

import {
    onAuthStateChanged,
    signOut
} from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

/* =========================================================
   CONFIGURAÇÃO
========================================================= */

// API oficial publicada no Render
const API_URL = "https://condominio-q18.onrender.com/api";

let todasQuotas = [];
let periodoActual = "2027-01";

let configuracaoQuotas = {
    valor: 12000,
    diaVencimento: 15
};

let eventosConfigurados = false;
let geracaoEmCurso = false;

const elementos = {
    nomeAdministrador: document.getElementById("nomeAdministrador"),
    avisoEstado: document.getElementById("avisoEstado"),

    filtroPeriodo: document.getElementById("filtroPeriodo"),
    pesquisaApartamento: document.getElementById("pesquisaApartamento"),
    filtroEstado: document.getElementById("filtroEstado"),

    listaQuotas: document.getElementById("listaQuotas"),
    contadorResultados: document.getElementById("contadorResultados"),
    periodoResumo: document.getElementById("periodoResumo"),

    totalQuotas: document.getElementById("totalQuotas"),
    valorTotal: document.getElementById("valorTotal"),
    valorPago: document.getElementById("valorPago"),
    valorPendente: document.getElementById("valorPendente"),

    actualizarBtn: document.getElementById("actualizarBtn"),
    gerarQuotasBtn: document.getElementById("gerarQuotasBtn"),
    exportarBtn: document.getElementById("exportarBtn"),

    modalGerar: document.getElementById("modalGerar"),
    periodoGeracao: document.getElementById("periodoGeracao"),
    fecharModal: document.getElementById("fecharModal"),
    cancelarGeracao: document.getElementById("cancelarGeracao"),
    confirmarGeracao: document.getElementById("confirmarGeracao"),
    mensagemGeracao: document.getElementById("mensagemGeracao"),

    logoutBtn: document.getElementById("logoutBtn")
};

/* =========================================================
   VERIFICAR ELEMENTOS OBRIGATÓRIOS
========================================================= */

function verificarElementos() {

    const obrigatorios = [
        "filtroPeriodo",
        "pesquisaApartamento",
        "filtroEstado",
        "listaQuotas",
        "totalQuotas",
        "valorTotal",
        "valorPago",
        "valorPendente",
        "actualizarBtn",
        "gerarQuotasBtn",
        "exportarBtn",
        "modalGerar",
        "periodoGeracao",
        "fecharModal",
        "cancelarGeracao",
        "confirmarGeracao",
        "logoutBtn"
    ];

    const ausentes = obrigatorios.filter(
        chave => !elementos[chave]
    );

    if (ausentes.length > 0) {

        throw new Error(
            `Elementos HTML não encontrados: ${ausentes.join(", ")}`
        );
    }
}

/* =========================================================
   FUNÇÕES AUXILIARES
========================================================= */

function formatarValor(valor) {

    const numero = Number(valor) || 0;

    return new Intl.NumberFormat("pt-AO", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    }).format(numero) + " Kz";
}

function escaparHTML(valor) {

    return String(valor ?? "").replace(/[&<>"']/g, caracter => {

        const entidades = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#039;"
        };

        return entidades[caracter];
    });
}

function obterNomeMes(periodo) {

    if (!periodo || !/^\d{4}-\d{2}$/.test(periodo)) {
        return periodo || "—";
    }

    const [ano, mes] = periodo.split("-").map(Number);

    const data = new Date(ano, mes - 1, 1);

    const nomeMes = new Intl.DateTimeFormat("pt-AO", {
        month: "long"
    }).format(data);

    return `${nomeMes.charAt(0).toUpperCase()}${nomeMes.slice(1)} ${ano}`;
}

function formatarData(data) {

    if (!data) return "—";

    let dataConvertida;

    if (
        typeof data === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(data)
    ) {

        const [ano, mes, dia] = data.split("-").map(Number);

        dataConvertida = new Date(ano, mes - 1, dia);

    } else if (data?.seconds) {

        dataConvertida = new Date(data.seconds * 1000);

    } else if (data?._seconds) {

        dataConvertida = new Date(data._seconds * 1000);

    } else {

        dataConvertida = new Date(data);
    }

    if (Number.isNaN(dataConvertida.getTime())) {
        return "—";
    }

    return new Intl.DateTimeFormat("pt-AO").format(dataConvertida);
}

function normalizarEstado(estado) {

    const valor = String(estado || "pendente")
        .trim()
        .toLowerCase()
        .replaceAll(" ", "_")
        .replaceAll("-", "_");

    const estadosConhecidos = [
        "paga",
        "parcialmente_paga",
        "pendente",
        "em_atraso",
        "em_validacao"
    ];

    return estadosConhecidos.includes(valor)
        ? valor
        : "pendente";
}

function obterEstadoVisual(estado) {

    const estados = {
        paga: {
            texto: "Paga",
            classe: "estado-paga"
        },

        parcialmente_paga: {
            texto: "Parcialmente paga",
            classe: "estado-parcial"
        },

        pendente: {
            texto: "Pendente",
            classe: "estado-pendente"
        },

        em_atraso: {
            texto: "Em atraso",
            classe: "estado-atraso"
        },

        em_validacao: {
            texto: "Em validação",
            classe: "estado-validacao"
        }
    };

    return estados[normalizarEstado(estado)];
}

function obterNumeroApartamento(apartamento) {

    const correspondencia = String(apartamento || "").match(/(\d+)$/);

    return correspondencia
        ? Number(correspondencia[1])
        : 0;
}

function mostrarAviso(
    mensagem,
    tipo = "info",
    destino = elementos.avisoEstado
) {

    if (!destino) return;

    destino.textContent = mensagem;
    destino.className = `notice notice-${tipo}`;
    destino.hidden = false;
}

function esconderAviso(destino = elementos.avisoEstado) {

    if (!destino) return;

    destino.hidden = true;
    destino.textContent = "";
}

function obterValorQuota(quota) {

    return Number(
        quota.valor ??
        quota.valorQuota ??
        0
    );
}

function obterValorPago(quota) {

    if (
        quota.valorPago !== undefined &&
        quota.valorPago !== null
    ) {

        return Number(quota.valorPago) || 0;
    }

    if (normalizarEstado(quota.estado) === "paga") {
        return obterValorQuota(quota);
    }

    return 0;
}

function obterSaldo(quota) {

    if (quota.saldo !== undefined && quota.saldo !== null) {

        return Math.max(
            0,
            Number(quota.saldo) || 0
        );
    }

    return Math.max(
        0,
        obterValorQuota(quota) - obterValorPago(quota)
    );
}

function obterVencimento(quota) {

    return quota.dataVencimento || quota.vencimento || null;
}

function obterPeriodo(quota) {

    return quota.periodo || periodoActual;
}

function extrairLista(dados) {

    if (Array.isArray(dados)) return dados;

    if (Array.isArray(dados?.quotas)) {
        return dados.quotas;
    }

    if (Array.isArray(dados?.dados)) {
        return dados.dados;
    }

    if (Array.isArray(dados?.resultados)) {
        return dados.resultados;
    }

    return [];
}

/* =========================================================
   COMUNICAÇÃO COM A API
========================================================= */

async function chamarAPI(caminho, opcoes = {}) {

    const utilizador = auth.currentUser;

    if (!utilizador) {

        throw new Error(
            "A sessão expirou. Inicia sessão novamente."
        );
    }

    const token = await utilizador.getIdToken(true);

    const url = `${API_URL}${caminho}`;

    let resposta;

    try {

        resposta = await fetch(url, {

            ...opcoes,

            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`,
                ...(opcoes.headers || {})
            }
        });

    } catch (erro) {

        console.error("Erro de ligação à API:", erro);

        throw new Error(
            "Não foi possível contactar o servidor. Verifica a ligação ou a configuração CORS."
        );
    }

    const texto = await resposta.text();

    let dados = {};

    try {

        dados = texto ? JSON.parse(texto) : {};

    } catch {

        console.error(
            "Resposta inválida da API:",
            texto
        );

        throw new Error(
            "O servidor devolveu uma resposta inválida."
        );
    }

    console.log("API:", url);
    console.log("Estado HTTP:", resposta.status);
    console.log("Resposta:", dados);

    if (!resposta.ok || dados.sucesso === false) {

        throw new Error(
            dados.erro ||
            dados.mensagem ||
            dados.message ||
            `Erro HTTP ${resposta.status}.`
        );
    }

    return dados;
}

/* =========================================================
   AUTORIZAÇÃO
========================================================= */

async function validarAdministrador(utilizador) {

    if (!utilizador) {

        window.location.href = "/src/pages/login.html";

        return false;
    }

    const resultadoToken = await utilizador.getIdTokenResult(true);

    const papel = resultadoToken.claims.role;

    if (!["admin", "super_admin"].includes(papel)) {

        alert(
            "Não tens autorização para aceder à gestão de quotas."
        );

        window.location.href = "/src/pages/dashboard.html";

        return false;
    }

    if (elementos.nomeAdministrador) {

        elementos.nomeAdministrador.textContent =
            utilizador.displayName ||
            utilizador.email ||
            "Administrador";
    }

    return true;
}

/* =========================================================
   CONFIGURAÇÃO DAS QUOTAS
========================================================= */

async function carregarConfiguracao() {

    try {

        const dados = await chamarAPI(
            "/quotas/configuracao"
        );

        const configuracao =
            dados.configuracao ||
            dados.dados ||
            dados;

        configuracaoQuotas = {

            valor: Number(
                configuracao.valor ??
                configuracao.valorQuota ??
                configuracao.valorMensal ??
                12000
            ),

            diaVencimento: Number(
                configuracao.diaVencimento ??
                configuracao.dia_vencimento ??
                15
            )
        };

        console.log(
            "Configuração das quotas:",
            configuracaoQuotas
        );

    } catch (erro) {

        console.warn(
            "Não foi possível carregar a configuração:",
            erro
        );

        mostrarAviso(
            "Não foi possível actualizar a configuração das quotas. Os valores de referência estão a ser mantidos.",
            "info"
        );
    }
}

/* =========================================================
   CARREGAR QUOTAS
========================================================= */

async function carregarQuotas() {

    periodoActual =
        elementos.filtroPeriodo.value || periodoActual;

    elementos.listaQuotas.innerHTML = `
        <tr>
            <td colspan="5" class="table-message">
                A carregar quotas...
            </td>
        </tr>
    `;

    try {

        const dados = await chamarAPI(
            `/quotas?periodo=${encodeURIComponent(periodoActual)}`
        );

        todasQuotas = extrairLista(dados);

        actualizarIndicadores();

        apresentarQuotas();

        if (elementos.periodoResumo) {

            elementos.periodoResumo.textContent =
                `Período seleccionado: ${obterNomeMes(periodoActual)}`;
        }

        esconderAviso();

    } catch (erro) {

        console.error(
            "Erro ao carregar quotas:",
            erro
        );

        todasQuotas = [];

        actualizarIndicadores();

        elementos.listaQuotas.innerHTML = `
            <tr>
                <td colspan="5" class="table-message">
                    Não foi possível carregar as quotas.
                    ${escaparHTML(erro.message)}
                </td>
            </tr>
        `;

        mostrarAviso(
            erro.message,
            "erro"
        );

        if (elementos.contadorResultados) {
            elementos.contadorResultados.textContent =
                "0 registos encontrados";
        }
    }
}

/* =========================================================
   INDICADORES FINANCEIROS
========================================================= */

function actualizarIndicadores() {

    const total = todasQuotas.length;

    const valorTotal = todasQuotas.reduce(
        (soma, quota) => soma + obterValorQuota(quota),
        0
    );

    const recebido = todasQuotas.reduce(
        (soma, quota) => soma + obterValorPago(quota),
        0
    );

    const porReceber = todasQuotas.reduce(
        (soma, quota) => soma + obterSaldo(quota),
        0
    );

    elementos.totalQuotas.textContent = total;

    elementos.valorTotal.textContent =
        formatarValor(valorTotal);

    elementos.valorPago.textContent =
        formatarValor(recebido);

    elementos.valorPendente.textContent =
        formatarValor(porReceber);
}

/* =========================================================
   FILTROS
========================================================= */

function obterQuotasFiltradas() {

    const pesquisa =
        elementos.pesquisaApartamento.value
            .trim()
            .toLowerCase();

    const estadoSeleccionado =
        elementos.filtroEstado.value;

    return todasQuotas

        .filter(quota => {

            const apartamento = String(
                quota.apartamento ||
                quota.numeroApartamento ||
                ""
            ).toLowerCase();

            const correspondeApartamento =
                !pesquisa ||
                apartamento.includes(pesquisa);

            const correspondeEstado =
                !estadoSeleccionado ||
                normalizarEstado(quota.estado) === estadoSeleccionado;

            return (
                correspondeApartamento &&
                correspondeEstado
            );
        })

        .sort((a, b) => {

            return obterNumeroApartamento(a.apartamento) -
                obterNumeroApartamento(b.apartamento);
        });
}

/* =========================================================
   APRESENTAR QUOTAS
========================================================= */

function apresentarQuotas() {

    const quotas = obterQuotasFiltradas();

    elementos.contadorResultados.textContent =
        `${quotas.length} ${
            quotas.length === 1
                ? "registo encontrado"
                : "registos encontrados"
        }`;

    if (quotas.length === 0) {

        elementos.listaQuotas.innerHTML = `
            <tr>
                <td colspan="5" class="table-message">
                    Não existem quotas para os filtros seleccionados.
                </td>
            </tr>
        `;

        return;
    }

    elementos.listaQuotas.innerHTML = quotas.map(quota => {

        const apartamento =
            quota.apartamento ||
            quota.numeroApartamento ||
            "—";

        const periodo = obterPeriodo(quota);

        const valor = obterValorQuota(quota);

        const vencimento = obterVencimento(quota);

        const estado = obterEstadoVisual(quota.estado);

        return `
            <tr>
                <td>
                    <strong>
                        ${escaparHTML(apartamento)}
                    </strong>
                </td>

                <td>
                    ${escaparHTML(obterNomeMes(periodo))}
                </td>

                <td class="valor-coluna">
                    ${escaparHTML(formatarValor(valor))}
                </td>

                <td>
                    ${escaparHTML(formatarData(vencimento))}
                </td>

                <td>
                    <span class="estado-badge ${estado.classe}">
                        ${escaparHTML(estado.texto)}
                    </span>
                </td>
            </tr>
        `;

    }).join("");
}

/* =========================================================
   MODAL DE GERAÇÃO
========================================================= */

function abrirModal() {

    esconderAviso(elementos.mensagemGeracao);

    elementos.periodoGeracao.value =
        elementos.filtroPeriodo.value ||
        periodoActual;

    elementos.modalGerar.hidden = false;

    document.body.classList.add("modal-open");
}

function fecharModal() {

    if (geracaoEmCurso) return;

    elementos.modalGerar.hidden = true;

    document.body.classList.remove("modal-open");

    esconderAviso(elementos.mensagemGeracao);
}

/* =========================================================
   GERAR QUOTAS
========================================================= */

async function gerarQuotas() {

    if (geracaoEmCurso) return;

    const periodo =
        elementos.periodoGeracao.value;

    if (!periodo || !/^\d{4}-(0[1-9]|1[0-2])$/.test(periodo)) {

        mostrarAviso(
            "Selecciona um período válido.",
            "erro",
            elementos.mensagemGeracao
        );

        return;
    }

    const [ano, mes] = periodo.split("-").map(Number);

    if (ano < 2027) {

        mostrarAviso(
            "O período seleccionado não pode ser anterior a Janeiro de 2027.",
            "erro",
            elementos.mensagemGeracao
        );

        return;
    }

    geracaoEmCurso = true;

    elementos.confirmarGeracao.disabled = true;

    elementos.confirmarGeracao.textContent =
        "A gerar...";

    esconderAviso(elementos.mensagemGeracao);

    try {

        console.log(
            "A solicitar geração de quotas:",
            periodo
        );

        const resultado = await chamarAPI(
            "/quotas/gerar",
            {
                method: "POST",

                body: JSON.stringify({
                    periodo
                })
            }
        );

        console.log(
            "Resultado da geração:",
            resultado
        );

        mostrarAviso(
            resultado.mensagem ||
            resultado.message ||
            "Operação de geração concluída.",
            "sucesso",
            elementos.mensagemGeracao
        );

        // Actualizar o período apresentado
        elementos.filtroPeriodo.value = periodo;

        periodoActual = periodo;

        // Consultar novamente os registos no servidor
        await carregarQuotas();

        // Não fechar automaticamente se a actualização falhar.
        if (todasQuotas.length > 0) {

            setTimeout(() => {

                elementos.modalGerar.hidden = true;

                document.body.classList.remove("modal-open");

            }, 1500);
        }

    } catch (erro) {

        console.error(
            "Erro ao gerar quotas:",
            erro
        );

        mostrarAviso(
            erro.message ||
            "Não foi possível gerar as quotas.",
            "erro",
            elementos.mensagemGeracao
        );

    } finally {

        geracaoEmCurso = false;

        elementos.confirmarGeracao.disabled = false;

        elementos.confirmarGeracao.textContent =
            "Confirmar geração";
    }
}

/* =========================================================
   EXPORTAR CSV
========================================================= */

function exportarCSV() {

    const quotas = obterQuotasFiltradas();

    if (quotas.length === 0) {

        mostrarAviso(
            "Não existem registos para exportar.",
            "erro"
        );

        return;
    }

    const linhas = [
        [
            "Apartamento",
            "Periodo",
            "Valor",
            "Vencimento",
            "Estado"
        ]
    ];

    quotas.forEach(quota => {

        const estado =
            obterEstadoVisual(quota.estado);

        linhas.push([

            quota.apartamento ||
            quota.numeroApartamento ||
            "",

            obterNomeMes(obterPeriodo(quota)),

            obterValorQuota(quota),

            formatarData(obterVencimento(quota)),

            estado.texto
        ]);
    });

    const csv = "\uFEFF" + linhas

        .map(linha => linha

            .map(valor =>
                `"${String(valor ?? "").replaceAll('"', '""')}"`
            )

            .join(";")
        )

        .join("\r\n");

    const ficheiro = new Blob(
        [csv],
        {
            type: "text/csv;charset=utf-8;"
        }
    );

    const url = URL.createObjectURL(ficheiro);

    const link = document.createElement("a");

    link.href = url;

    link.download = `quotas-${periodoActual}.csv`;

    document.body.appendChild(link);

    link.click();

    link.remove();

    URL.revokeObjectURL(url);
}

/* =========================================================
   EVENTOS
========================================================= */

function configurarEventos() {

    if (eventosConfigurados) return;

    eventosConfigurados = true;

    elementos.filtroPeriodo.addEventListener(
        "change",
        carregarQuotas
    );

    elementos.pesquisaApartamento.addEventListener(
        "input",
        apresentarQuotas
    );

    elementos.filtroEstado.addEventListener(
        "change",
        apresentarQuotas
    );

    elementos.actualizarBtn.addEventListener(
        "click",
        async () => {

            elementos.actualizarBtn.disabled = true;

            elementos.actualizarBtn.textContent =
                "A actualizar...";

            try {

                await carregarConfiguracao();

                await carregarQuotas();

            } finally {

                elementos.actualizarBtn.disabled = false;

                elementos.actualizarBtn.textContent =
                    "Actualizar";
            }
        }
    );

    elementos.gerarQuotasBtn.addEventListener(
        "click",
        abrirModal
    );

    elementos.fecharModal.addEventListener(
        "click",
        fecharModal
    );

    elementos.cancelarGeracao.addEventListener(
        "click",
        fecharModal
    );

    elementos.confirmarGeracao.addEventListener(
        "click",
        gerarQuotas
    );

    elementos.exportarBtn.addEventListener(
        "click",
        exportarCSV
    );

    elementos.modalGerar.addEventListener(
        "click",
        evento => {

            if (evento.target === elementos.modalGerar) {
                fecharModal();
            }
        }
    );

    elementos.logoutBtn.addEventListener(
        "click",
        async () => {

            try {

                await signOut(auth);

                window.location.href =
                    "/src/pages/login.html";

            } catch (erro) {

                console.error(
                    "Erro ao terminar sessão:",
                    erro
                );

                alert(
                    "Não foi possível terminar sessão."
                );
            }
        }
    );
}

/* =========================================================
   INICIALIZAÇÃO
========================================================= */

onAuthStateChanged(auth, async utilizador => {

    if (!utilizador) {

        window.location.href =
            "/src/pages/login.html";

        return;
    }

    try {

        verificarElementos();

        const autorizado =
            await validarAdministrador(utilizador);

        if (!autorizado) return;

        configurarEventos();

        await carregarConfiguracao();

        await carregarQuotas();

        console.log(
            "Gestão de quotas inicializada correctamente."
        );

    } catch (erro) {

        console.error(
            "Erro ao inicializar a página:",
            erro
        );

        mostrarAviso(
            erro.message ||
            "Ocorreu um erro ao abrir a gestão de quotas.",
            "erro"
        );
    }
});
