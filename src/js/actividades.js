import { API_BASE as API_URL } from "./api-config.js";

import { auth, db } from "../firebase/config.js";

import {
    onAuthStateChanged,
    getIdTokenResult,
    signOut
} from "firebase/auth";

import {
    doc,
    getDoc
} from "firebase/firestore";




const elementos = {
    nomeAdministrador: document.getElementById("nomeAdministrador"),
    total: document.getElementById("totalActividades"),
    hoje: document.getElementById("actividadesHoje"),
    criadas: document.getElementById("contasCriadas"),
    passwords: document.getElementById("passwordsAlteradas"),
    pesquisa: document.getElementById("pesquisaActividade"),
    filtroAccao: document.getElementById("filtroAccao"),
    filtroData: document.getElementById("filtroData"),
    lista: document.getElementById("listaActividades"),
    mensagem: document.getElementById("mensagemActividades"),
    vazias: document.getElementById("actividadesVazias"),
    contador: document.getElementById("contadorResultados"),
    actualizar: document.getElementById("actualizarBtn"),
    exportar: document.getElementById("exportarBtn"),
    menuToggle: document.getElementById("menuToggle"),
    sidebar: document.getElementById("sidebar")
};


let actividades = [];
let actividadesFiltradas = [];


const nomesAccoes = {
    CRIAR_MORADOR: "Morador criado",
    CRIAR_ADMINISTRADOR: "Administrador criado",

    REDEFINIR_PASSWORD_MORADOR: "Palavra-passe do morador redefinida",
    REDEFINIR_PASSWORD_ADMIN: "Palavra-passe do administrador redefinida",
    ALTERAR_PASSWORD: "Palavra-passe alterada",

    ACTIVAR_ADMIN: "Administrador activado",
    DESACTIVAR_ADMIN: "Administrador desactivado",

    GERAR_QUOTAS: "Quotas geradas",

    REGISTAR_PAGAMENTO: "Pagamento registado",
    APROVAR_PAGAMENTO: "Pagamento aprovado",
    REJEITAR_PAGAMENTO: "Pagamento rejeitado",

    despesa_registada_pendente: "Despesa registada para aprovação",
    despesa_registada_aprovada: "Despesa aprovada",

    MORADOR_CRIADO: "Morador criado",
    ADMIN_CRIADO: "Administrador criado",
    PASSWORD_REDEFINIDA: "Palavra-passe redefinida",
    PASSWORD_ALTERADA: "Palavra-passe alterada",
    MORADOR_ACTIVADO: "Morador activado",
    MORADOR_DESACTIVADO: "Morador desactivado",
    ADMIN_ACTIVADO: "Administrador activado",
    ADMIN_DESACTIVADO: "Administrador desactivado"
};


// DATA

function obterData(valor) {
    if (!valor) return null;

    // Suporte para Timestamp do Firestore
    if (typeof valor.toDate === "function") {
        const data = valor.toDate();
        return Number.isNaN(data.getTime()) ? null : data;
    }

    // Suporte para timestamp serializado
    if (typeof valor === "object") {
        if (valor.seconds !== undefined) {
            const data = new Date(valor.seconds * 1000);
            return Number.isNaN(data.getTime()) ? null : data;
        }

        if (valor._seconds !== undefined) {
            const data = new Date(valor._seconds * 1000);
            return Number.isNaN(data.getTime()) ? null : data;
        }
    }

    const data = new Date(valor);

    return Number.isNaN(data.getTime()) ? null : data;
}


function formatarData(valor) {
    const data = obterData(valor);

    if (!data) {
        return {
            dia: "Data indisponível",
            hora: ""
        };
    }

    return {
        dia: data.toLocaleDateString("pt-PT"),
        hora: data.toLocaleTimeString("pt-PT", {
            hour: "2-digit",
            minute: "2-digit"
        })
    };
}


function obterNomeAccao(acao) {
    return nomesAccoes[acao] || acao || "Operação registada";
}


function obterClasseAccao(acao) {
    if (acao?.includes("CRIADO")) return "create";

    if (acao?.includes("PASSWORD")) return "password";

    if (
        acao?.includes("ACTIVADO") ||
        acao?.includes("DESACTIVADO")
    ) {
        return "status";
    }

    return "";
}


// ELEMENTOS DA TABELA

function criarCelula(texto, classe = "") {
    const td = document.createElement("td");

    td.textContent = texto || "—";

    if (classe) {
        td.className = classe;
    }

    return td;
}


function criarPessoa(nome, email) {
    const div = document.createElement("div");
    div.className = "activity-person";

    const strong = document.createElement("strong");
    strong.textContent = nome || "Utilizador";

    const small = document.createElement("small");
    small.textContent = email || "";

    div.append(strong, small);

    return div;
}


function criarAccao(acao) {
    const span = document.createElement("span");

    span.className =
        `activity-action ${obterClasseAccao(acao)}`;

    const icone = document.createElement("i");

    if (acao?.includes("CRIADO")) {
        icone.className = "fa-solid fa-user-plus";
    } else if (acao?.includes("PASSWORD")) {
        icone.className = "fa-solid fa-key";
    } else if (acao?.includes("ACTIVADO")) {
        icone.className = "fa-solid fa-circle-check";
    } else if (acao?.includes("DESACTIVADO")) {
        icone.className = "fa-solid fa-ban";
    } else {
        icone.className = "fa-solid fa-circle-info";
    }

    const texto = document.createElement("span");

    texto.textContent = obterNomeAccao(acao);

    span.append(icone, texto);

    return span;
}


// RENDERIZAR ACTIVIDADES

function renderizarActividades(lista) {
    elementos.lista.replaceChildren();

    elementos.vazias.hidden = lista.length !== 0;

    if (lista.length === 0) {
        elementos.contador.textContent =
            "0 registos encontrados.";

        return;
    }

    elementos.contador.textContent =
        `${lista.length} registo(s) apresentado(s).`;

    lista.forEach(atividade => {
        const tr = document.createElement("tr");

        // Acção
        const tdAccao = document.createElement("td");

        tdAccao.appendChild(
            criarAccao(atividade.acao)
        );

        // Responsável
        const tdResponsavel = document.createElement("td");

        tdResponsavel.appendChild(
            criarPessoa(
                atividade.actorNome,
                atividade.actorEmail
            )
        );

        // Utilizador afectado
        const tdAlvo = document.createElement("td");

        tdAlvo.appendChild(
            criarPessoa(
                atividade.alvoNome,
                atividade.alvoUid
                    ? `ID: ${atividade.alvoUid}`
                    : atividade.alvoTipo || ""
            )
        );

        // Apartamento
        const tdApartamento = criarCelula(
            atividade.apartamento || "—"
        );

        // Data e hora
        const tdData = document.createElement("td");

        tdData.className = "activity-date";

        const dataFormatada = formatarData(
            atividade.criadoEm
        );

        const dataStrong = document.createElement("strong");

        dataStrong.textContent = dataFormatada.dia;

        const horaSmall = document.createElement("small");

        horaSmall.textContent = dataFormatada.hora;

        tdData.append(dataStrong, horaSmall);

        tr.append(
            tdAccao,
            tdResponsavel,
            tdAlvo,
            tdApartamento,
            tdData
        );

        elementos.lista.appendChild(tr);
    });
}


// ESTATÃSTICAS

function actualizarEstatisticas(lista) {
    const hoje = new Date();

    const actividadesHoje = lista.filter(atividade => {
        const data = obterData(atividade.criadoEm);

        return data &&
            data.getDate() === hoje.getDate() &&
            data.getMonth() === hoje.getMonth() &&
            data.getFullYear() === hoje.getFullYear();
    });

    const contasCriadas = lista.filter(atividade =>
        [
            "MORADOR_CRIADO",
            "ADMIN_CRIADO"
        ].includes(atividade.acao)
    );

    const passwords = lista.filter(atividade =>
        [
            "PASSWORD_REDEFINIDA",
            "PASSWORD_ALTERADA"
        ].includes(atividade.acao)
    );

    elementos.total.textContent = lista.length;

    elementos.hoje.textContent = actividadesHoje.length;

    elementos.criadas.textContent = contasCriadas.length;

    elementos.passwords.textContent = passwords.length;
}


// FILTROS

function aplicarFiltros() {
    const pesquisa = elementos.pesquisa.value
        .trim()
        .toLowerCase();

    const accao = elementos.filtroAccao.value;

    const dataSelecionada = elementos.filtroData.value;

    actividadesFiltradas = actividades.filter(atividade => {
        const textoPesquisa = [
            atividade.acao,
            atividade.descricao,
            atividade.actorNome,
            atividade.actorEmail,
            atividade.alvoNome,
            atividade.alvoUid,
            atividade.apartamento
        ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();

        const correspondePesquisa =
            !pesquisa ||
            textoPesquisa.includes(pesquisa);

        const correspondeAccao =
            !accao ||
            atividade.acao === accao;

        const data = obterData(atividade.criadoEm);

        const correspondeData =
            !dataSelecionada ||
            (
                data &&
                [
                    data.getFullYear(),
                    String(data.getMonth() + 1).padStart(2, "0"),
                    String(data.getDate()).padStart(2, "0")
                ].join("-") === dataSelecionada
            );

        return correspondePesquisa &&
            correspondeAccao &&
            correspondeData;
    });

    renderizarActividades(actividadesFiltradas);
}


// CARREGAR ACTIVIDADES

async function carregarActividades() {
    elementos.mensagem.className = "activity-message";

    elementos.mensagem.textContent =
        "A carregar histórico de actividades...";

    elementos.mensagem.hidden = false;

    elementos.actualizar.disabled = true;

    try {
        const utilizador = auth.currentUser;

        if (!utilizador) {
            throw new Error(
                "Sessão não encontrada. Inicie sessão novamente."
            );
        }

        const token = await utilizador.getIdToken(true);

        const resposta = await fetch(
            `${API_URL}/actividades?limite=200`,
            {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${token}`,
                    Accept: "application/json"
                }
            }
        );

        const dados = await resposta.json().catch(() => ({}));

        if (!resposta.ok) {
            throw new Error(
                dados.erro ||
                dados.message ||
                `Erro HTTP ${resposta.status} ao carregar actividades.`
            );
        }

        actividades = Array.isArray(dados)
            ? dados
            : (
                dados.actividades ||
                dados.atividades ||
                dados.registos ||
                []
            );

        if (!Array.isArray(actividades)) {
            throw new Error(
                "O servidor devolveu um formato de actividades inválido."
            );
        }

        actividades = actividades.map(atividade => ({
            ...atividade,
            actorNome: atividade.actorNome || atividade.nome || "Utilizador",
            actorEmail: atividade.actorEmail || "",
            actorRole: atividade.actorRole || atividade.role || "",
            alvoNome: atividade.alvoNome ||
                atividade.apartamento ||
                (atividade.alvoUid ? "Utilizador" : "—"),
            alvoTipo: atividade.alvoTipo ||
                (atividade.apartamento ? "Apartamento" : "")
        }));

        actualizarEstatisticas(actividades);

        elementos.mensagem.hidden = true;

        aplicarFiltros();

    } catch (erro) {
        console.error(
            "Erro ao carregar actividades:",
            erro
        );

        elementos.lista.replaceChildren();

        elementos.vazias.hidden = true;

        elementos.mensagem.hidden = false;

        elementos.mensagem.className =
            "activity-message error";

        elementos.mensagem.textContent =
            erro.message ||
            "Ocorreu um erro ao carregar o histórico.";

        elementos.contador.textContent =
            "Não foi possível carregar os registos.";

    } finally {
        elementos.actualizar.disabled = false;
    }
}


// EXPORTAR CSV

function exportarCSV() {
    if (actividadesFiltradas.length === 0) {
        alert("Não existem actividades para exportar.");
        return;
    }

    const cabecalho = [
        "Accao",
        "Descricao",
        "Responsavel",
        "Email do responsavel",
        "Perfil",
        "Utilizador afectado",
        "Tipo de utilizador",
        "Apartamento",
        "Data"
    ];

    const linhas = actividadesFiltradas.map(atividade => [
        obterNomeAccao(atividade.acao),
        atividade.descricao,
        atividade.actorNome,
        atividade.actorEmail,
        atividade.actorRole,
        atividade.alvoNome,
        atividade.alvoTipo,
        atividade.apartamento,
        formatarData(atividade.criadoEm).dia +
            " " +
            formatarData(atividade.criadoEm).hora
    ]);

    function escaparCSV(valor) {
        const texto = String(valor ?? "")
            .replace(/"/g, '""');

        return `"${texto}"`;
    }

    const conteudo = [
        cabecalho,
        ...linhas
    ]
        .map(linha =>
            linha.map(escaparCSV).join(";")
        )
        .join("\r\n");

    const ficheiro = new Blob(
        ["\uFEFF" + conteudo],
        {
            type: "text/csv;charset=utf-8;"
        }
    );

    const url = URL.createObjectURL(ficheiro);

    const link = document.createElement("a");

    link.href = url;

    link.download =
        `actividades-condominio-q18-${new Date().toISOString().slice(0, 10)}.csv`;

    document.body.appendChild(link);

    link.click();

    link.remove();

    URL.revokeObjectURL(url);
}


// VERIFICAR ACESSO

async function verificarAcesso(utilizador) {
    try {
        const token = await getIdTokenResult(
            utilizador,
            true
        );

        const role = token.claims.role;

        if (role !== "super_admin") {
            alert(
                "Acesso reservado ao Super Administrador."
            );

            window.location.replace("/src/pages/admin.html");

            return false;
        }

        const perfilRef = doc(
            db,
            "utilizadores",
            utilizador.uid
        );

        const perfilSnap = await getDoc(perfilRef);

        if (!perfilSnap.exists()) {
            await signOut(auth);

            window.location.replace("/");

            return false;
        }

        const perfil = perfilSnap.data();

        if (perfil.ativo !== true) {
            await signOut(auth);

            window.location.replace("/");

            return false;
        }

        elementos.nomeAdministrador.textContent =
            perfil.nome ||
            perfil.nomeCompleto ||
            "Super Administrador";

        return true;

    } catch (erro) {
        console.error(
            "Erro ao verificar acesso:",
            erro
        );

        await signOut(auth);

        window.location.replace("/");

        return false;
    }
}


// EVENTOS

elementos.pesquisa.addEventListener(
    "input",
    aplicarFiltros
);

elementos.filtroAccao.addEventListener(
    "change",
    aplicarFiltros
);

elementos.filtroData.addEventListener(
    "change",
    aplicarFiltros
);

elementos.actualizar.addEventListener(
    "click",
    carregarActividades
);

elementos.exportar.addEventListener(
    "click",
    exportarCSV
);


// AUTENTICAÃ‡ÃƒO

onAuthStateChanged(auth, async utilizador => {
    if (!utilizador) {
        window.location.replace("/");
        return;
    }

    const autorizado = await verificarAcesso(
        utilizador
    );

    if (autorizado) {
        await carregarActividades();
    }
});


