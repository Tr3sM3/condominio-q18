import { API_BASE } from "./api-config.js";

import {
    onAuthStateChanged,
    signOut
} from "firebase/auth";

import {
    doc,
    getDoc
} from "firebase/firestore";

import { auth, db } from "../firebase/config.js";

const elemento = id => document.getElementById(id);

const formulario = elemento("formMulta");
const lista = elemento("listaMultas");
const mensagemFormulario = elemento("mensagemFormularioMulta");
const mensagemLista = elemento("mensagemListaMultas");
const botaoGuardar = elemento("guardarMulta");
const botaoCancelar = elemento("cancelarEdicaoMulta");

let utilizadorActual = null;
let multas = [];

const apartamentos = [
    "Q18A01", "Q18A02", "Q18A03", "Q18A04",
    "Q18A11", "Q18A12", "Q18A13", "Q18A14",
    "Q18A21", "Q18A22", "Q18A23", "Q18A24",
    "Q18A31", "Q18A32", "Q18A33", "Q18A34",
    "Q18A41", "Q18A42", "Q18A43", "Q18A44",
    "Q18A51", "Q18A52", "Q18A53", "Q18A54",
    "Q18A61", "Q18A62", "Q18A63", "Q18A64",
    "Q18A71", "Q18A72", "Q18A73", "Q18A74",
    "Q18A81", "Q18A82", "Q18A83", "Q18A84",
    "Q18A91", "Q18A92", "Q18A93", "Q18A94",
    "Q18A101", "Q18A102", "Q18A103", "Q18A104"
];

const formatarValor = valor =>
    new Intl.NumberFormat("pt-AO", {
        style: "currency",
        currency: "AOA",
        maximumFractionDigits: 0
    }).format(Number(valor) || 0);

function dataLocalISO() {
    const data = new Date();
    const ano = data.getFullYear();
    const mes = String(data.getMonth() + 1).padStart(2, "0");
    const dia = String(data.getDate()).padStart(2, "0");

    return `${ano}-${mes}-${dia}`;
}

function formatarData(valor) {
    if (!valor) return "Data não disponível";

    let data;

    if (typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
        const [ano, mes, dia] = valor.split("-").map(Number);
        data = new Date(ano, mes - 1, dia);
    } else if (typeof valor.toDate === "function") {
        data = valor.toDate();
    } else if (typeof valor.seconds === "number") {
        data = new Date(valor.seconds * 1000);
    } else if (typeof valor._seconds === "number") {
        data = new Date(valor._seconds * 1000);
    } else {
        data = new Date(valor);
    }

    if (Number.isNaN(data.getTime())) {
        return "Data não disponível";
    }

    return new Intl.DateTimeFormat("pt-AO", {
        dateStyle: "medium"
    }).format(data);
}

function mostrarMensagem(elementoMensagem, texto, tipo = "info") {
    elementoMensagem.textContent = texto;
    elementoMensagem.dataset.tipo = tipo;
}

function criarElemento(tag, classe, texto) {
    const node = document.createElement(tag);

    if (classe) node.className = classe;
    if (texto !== undefined) node.textContent = texto;

    return node;
}

async function validarAdministrador(user) {
    const token = await user.getIdTokenResult(true);
    const role = token.claims.role;

    if (!["super_admin", "admin"].includes(role)) {
        throw new Error("Apenas administradores podem aceder a esta página.");
    }

    const resultado = await getDoc(doc(db, "utilizadores", user.uid));

    if (!resultado.exists()) {
        throw new Error("O perfil do administrador não foi encontrado.");
    }

    const perfil = resultado.data();

    if (perfil.ativo === false || perfil.activo === false) {
        throw new Error("A tua conta encontra-se desactivada.");
    }

    if (
        token.claims.mustChangePassword === true ||
        perfil.deveAlterarPassword === true
    ) {
        window.location.replace("/src/pages/alterar-password.html");
        return null;
    }

    return perfil;
}

async function chamarAPI(caminho, opcoes = {}) {
    if (!utilizadorActual) {
        throw new Error("Sessão administrativa não encontrada.");
    }

    const token = await utilizadorActual.getIdToken(true);

    const resposta = await fetch(`${API_BASE}${caminho}`, {
        ...opcoes,
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
            ...(opcoes.headers || {})
        }
    });

    let dados;

    try {
        dados = await resposta.json();
    } catch {
        throw new Error("O servidor devolveu uma resposta inválida.");
    }

    if (!resposta.ok || dados.sucesso === false) {
        throw new Error(
            dados.erro ||
            dados.mensagem ||
            "Não foi possível concluir a operação."
        );
    }

    return dados;
}

function preencherApartamentos() {
    const select = elemento("apartamentoMulta");

    select.innerHTML = '<option value="">Seleccionar apartamento</option>';

    apartamentos.forEach(apartamento => {
        const opcao = document.createElement("option");
        opcao.value = apartamento;
        opcao.textContent = apartamento;
        select.appendChild(opcao);
    });
}

function actualizarEstatisticas() {
    elemento("totalMultas").textContent = multas.length;

    elemento("totalPendentes").textContent =
        multas.filter(multa => multa.estado === "pendente").length;

    elemento("totalPagas").textContent =
        multas.filter(multa => multa.estado === "paga").length;

    elemento("totalAnuladas").textContent =
        multas.filter(multa => multa.estado === "anulada").length;
}

function criarBotaoAcao(texto, classe, acao, id, icone) {
    const botao = criarElemento("button", classe);
    botao.type = "button";
    botao.dataset.acao = acao;
    botao.dataset.id = id;

    const icon = criarElemento("i", icone);
    const label = criarElemento("span", "", texto);

    botao.append(icon, label);

    return botao;
}

function criarCartaoMulta(multa) {
    const cartao = criarElemento("article", "multa-card");

    const cabecalho = criarElemento("div", "multa-card-cabecalho");

    const identificacao = criarElemento("div", "multa-identificacao");

    identificacao.append(
        criarElemento("h3", "", multa.apartamento || "Apartamento"),
        criarElemento("p", "", multa.motivo || "Sem motivo indicado")
    );

    const estado = criarElemento(
        "span",
        `multa-estado estado-${multa.estado}`,
        {
            pendente: "Pendente",
            paga: "Paga",
            anulada: "Anulada"
        }[multa.estado] || multa.estado
    );

    cabecalho.append(identificacao, estado);

    const descricao = criarElemento(
        "p",
        "multa-descricao",
        multa.descricao || "Sem descrição."
    );

    const detalhes = criarElemento("div", "multa-detalhes");

    detalhes.append(
        criarElemento(
            "span",
            "",
            `Valor: ${formatarValor(multa.valor)}`
        ),
        criarElemento(
            "span",
            "",
            `Data: ${formatarData(multa.dataMulta)}`
        )
    );

    const acoes = criarElemento("div", "multa-acoes");

    acoes.append(
        criarBotaoAcao(
            "Editar",
            "botao-multa botao-multa-editar",
            "editar",
            multa.id,
            "fas fa-edit"
        )
    );

    if (multa.estado === "pendente") {
        acoes.append(
            criarBotaoAcao(
                "Marcar paga",
                "botao-multa botao-multa-pagar",
                "pagar",
                multa.id,
                "fas fa-check-circle"
            ),
            criarBotaoAcao(
                "Anular",
                "botao-multa botao-multa-anular",
                "anular",
                multa.id,
                "fas fa-ban"
            )
        );
    } else if (multa.estado === "paga") {
        acoes.append(
            criarBotaoAcao(
                "Reabrir",
                "botao-multa botao-multa-reabrir",
                "reabrir",
                multa.id,
                "fas fa-undo"
            ),
            criarBotaoAcao(
                "Anular",
                "botao-multa botao-multa-anular",
                "anular",
                multa.id,
                "fas fa-ban"
            )
        );
    } else if (multa.estado === "anulada") {
        acoes.append(
            criarBotaoAcao(
                "Reabrir",
                "botao-multa botao-multa-reabrir",
                "reabrir",
                multa.id,
                "fas fa-undo"
            )
        );
    }

    cartao.append(cabecalho, descricao, detalhes, acoes);

    return cartao;
}

function renderizarMultas() {
    const pesquisa = elemento("pesquisaMultas").value
        .trim()
        .toLowerCase();

    const estado = elemento("filtroEstadoMulta").value;

    const filtradas = multas.filter(multa => {
        const correspondePesquisa = [
            multa.apartamento,
            multa.motivo,
            multa.descricao
        ].some(valor =>
            String(valor || "").toLowerCase().includes(pesquisa)
        );

        const correspondeEstado =
            !estado || multa.estado === estado;

        return correspondePesquisa && correspondeEstado;
    });

    lista.replaceChildren();

    if (!filtradas.length) {
        mostrarMensagem(
            mensagemLista,
            multas.length
                ? "Não existem multas que correspondam aos filtros."
                : "Ainda não existem multas registadas.",
            "info"
        );
        return;
    }

    mostrarMensagem(
        mensagemLista,
        `${filtradas.length} multa(s) encontrada(s).`,
        "sucesso"
    );

    filtradas.forEach(multa => {
        lista.appendChild(criarCartaoMulta(multa));
    });
}

async function carregarMultas() {
    mostrarMensagem(mensagemLista, "A carregar multas...");

    try {
        const dados = await chamarAPI("/multas");

        multas = Array.isArray(dados.multas) ? dados.multas : [];

        actualizarEstatisticas();
        renderizarMultas();
    } catch (erro) {
        mostrarMensagem(mensagemLista, erro.message, "erro");
    }
}

function limparFormulario() {
    formulario.reset();

    elemento("multaId").value = "";
    elemento("dataMulta").value = dataLocalISO();

    elemento("tituloFormulario").textContent = "Registar nova multa";

    botaoGuardar.innerHTML =
        '<i class="fas fa-save"></i> Registar multa';

    botaoCancelar.hidden = true;
}

function editarMulta(id) {
    const multa = multas.find(item => item.id === id);

    if (!multa) {
        mostrarMensagem(
            mensagemFormulario,
            "Não foi possível localizar esta multa.",
            "erro"
        );
        return;
    }

    elemento("multaId").value = multa.id;
    elemento("apartamentoMulta").value = multa.apartamento;
    elemento("motivoMulta").value = multa.motivo;
    elemento("descricaoMulta").value = multa.descricao;
    elemento("valorMulta").value = multa.valor;
    elemento("dataMulta").value = multa.dataMulta;

    elemento("tituloFormulario").textContent = "Editar multa";

    botaoGuardar.innerHTML =
        '<i class="fas fa-save"></i> Guardar alterações';

    botaoCancelar.hidden = false;

    mostrarMensagem(
        mensagemFormulario,
        "Estás a editar uma multa existente.",
        "info"
    );

    formulario.scrollIntoView({
        behavior: "smooth",
        block: "start"
    });
}

async function guardarMulta(evento) {
    evento.preventDefault();

    const id = elemento("multaId").value.trim();

    const dados = {
        apartamento: elemento("apartamentoMulta").value,
        motivo: elemento("motivoMulta").value.trim(),
        descricao: elemento("descricaoMulta").value.trim(),
        valor: Number(elemento("valorMulta").value),
        dataMulta: elemento("dataMulta").value
    };

    if (
        !dados.apartamento ||
        dados.motivo.length < 3 ||
        dados.descricao.length < 5 ||
        !Number.isSafeInteger(dados.valor) ||
        dados.valor <= 0 ||
        !dados.dataMulta
    ) {
        mostrarMensagem(
            mensagemFormulario,
            "Verifica todos os campos. O valor deve ser um número inteiro positivo.",
            "erro"
        );
        return;
    }

    botaoGuardar.disabled = true;
    mostrarMensagem(mensagemFormulario, "A guardar multa...");

    try {
        const resultado = await chamarAPI(
            id ? `/multas/${encodeURIComponent(id)}` : "/multas",
            {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify(dados)
            }
        );

        mostrarMensagem(
            mensagemFormulario,
            resultado.mensagem || "Operação concluída com sucesso.",
            "sucesso"
        );

        limparFormulario();
        await carregarMultas();
    } catch (erro) {
        mostrarMensagem(mensagemFormulario, erro.message, "erro");
    } finally {
        botaoGuardar.disabled = false;
    }
}

async function alterarEstado(id, estado) {
    const multa = multas.find(item => item.id === id);

    if (!multa) return;

    const mensagens = {
        paga: `Confirmas que a multa do apartamento ${multa.apartamento} foi paga?`,
        anulada: `Confirmas a anulação da multa do apartamento ${multa.apartamento}? O registo será preservado.`,
        pendente: `Queres reabrir a multa do apartamento ${multa.apartamento} e voltar a colocá-la como pendente?`
    };

    if (!window.confirm(mensagens[estado])) return;

    try {
        await chamarAPI(`/multas/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: JSON.stringify({ estado })
        });

        mostrarMensagem(
            mensagemLista,
            "Estado da multa actualizado com sucesso.",
            "sucesso"
        );

        await carregarMultas();
    } catch (erro) {
        mostrarMensagem(mensagemLista, erro.message, "erro");
    }
}

function configurarEventos() {
    formulario.addEventListener("submit", guardarMulta);

    botaoCancelar.addEventListener("click", () => {
        limparFormulario();

        mostrarMensagem(
            mensagemFormulario,
            "Edição cancelada.",
            "info"
        );
    });

    elemento("pesquisaMultas").addEventListener(
        "input",
        renderizarMultas
    );

    elemento("filtroEstadoMulta").addEventListener(
        "change",
        renderizarMultas
    );

    lista.addEventListener("click", async evento => {
        const botao = evento.target.closest("button[data-acao]");

        if (!botao) return;

        const { acao, id } = botao.dataset;

        if (acao === "editar") {
            editarMulta(id);
            return;
        }

        const estados = {
            pagar: "paga",
            anular: "anulada",
            reabrir: "pendente"
        };

        const estado = estados[acao];

        if (!estado) return;

        botao.disabled = true;

        try {
            await alterarEstado(id, estado);
        } finally {
            botao.disabled = false;
        }
    });
}

async function iniciarPagina(user) {
    utilizadorActual = user;

    try {
        const perfil = await validarAdministrador(user);

        if (!perfil) return;

        elemento("nomeAdministrador").textContent =
            perfil.nome || user.displayName || "Administrador";

        preencherApartamentos();
        configurarEventos();
        limparFormulario();

        await carregarMultas();
    } catch (erro) {
        console.error("Erro ao iniciar gestão de multas:", erro);

        mostrarMensagem(mensagemLista, erro.message, "erro");

        window.alert(erro.message);

        await signOut(auth);
        window.location.replace("/");
    }
}

onAuthStateChanged(auth, user => {
    if (!user) {
        window.location.replace("/");
        return;
    }

    iniciarPagina(user);
});