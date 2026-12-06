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

const modulo = document.body.dataset.modulo;
const ehComunicado = modulo === "comunicados";

const endpoint = ehComunicado
    ? "/comunicados"
    : "/ocorrencias";

const elemento = id => document.getElementById(id);

const formulario = elemento("formConteudo");
const lista = elemento("listaConteudos");
const mensagemFormulario = elemento("mensagemFormulario");
const mensagemLista = elemento("mensagemLista");
const botaoGuardar = elemento("guardarConteudo");
const botaoCancelar = elemento("cancelarEdicao");

let utilizadorActual = null;
let registos = [];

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

function mostrarMensagem(elementoMensagem, texto, tipo = "info") {
    elementoMensagem.textContent = texto;
    elementoMensagem.dataset.tipo = tipo;
}

function formatarData(valor) {
    if (!valor) return "Data não disponível";

    let data;

    if (typeof valor.toDate === "function") {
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
        dateStyle: "medium",
        timeStyle: "short"
    }).format(data);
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
        throw new Error(dados.erro || dados.mensagem || "Não foi possível concluir a operação.");
    }

    return dados;
}

function configurarPagina() {
    if (ehComunicado) {
        elemento("camposComunicado").hidden = false;
        elemento("camposOcorrencia").hidden = true;
        elemento("rotuloDescricao").textContent = "Mensagem";
        elemento("descricaoConteudo").placeholder = "Escreve o comunicado...";
        elemento("tituloFormulario").textContent = "Criar comunicado";
        elemento("descricaoFormulario").textContent =
            "Publica informações para os moradores do condomínio.";
        elemento("rotuloEstadoUm").textContent = "Publicados";
        elemento("rotuloEstadoDois").textContent = "Rascunhos";

        elemento("filtroEstado").innerHTML = `
            <option value="">Todos os estados</option>
            <option value="rascunho">Rascunho</option>
            <option value="publicado">Publicado</option>
            <option value="arquivado">Arquivado</option>
        `;
    } else {
        elemento("camposComunicado").hidden = true;
        elemento("camposOcorrencia").hidden = false;
        elemento("rotuloDescricao").textContent = "Descrição";
        elemento("descricaoConteudo").placeholder = "Descreve a ocorrência...";
        elemento("tituloFormulario").textContent = "Registar ocorrência";
        elemento("descricaoFormulario").textContent =
            "Escolhe se a ocorrência é geral ou destinada a um apartamento.";
        elemento("rotuloEstadoUm").textContent = "Abertas";
        elemento("rotuloEstadoDois").textContent = "Resolvidas";

        elemento("filtroEstado").innerHTML = `
            <option value="">Todos os estados</option>
            <option value="aberta">Aberta</option>
            <option value="em_tratamento">Em tratamento</option>
            <option value="resolvida">Resolvida</option>
        `;

        const selectApartamento = elemento("apartamentoOcorrencia");

        apartamentos.forEach(apartamento => {
            const opcao = document.createElement("option");
            opcao.value = apartamento;
            opcao.textContent = apartamento;
            selectApartamento.appendChild(opcao);
        });
    }
}

function actualizarEstatisticas() {
    elemento("totalRegistos").textContent = registos.length;

    if (ehComunicado) {
        elemento("totalEstadoUm").textContent =
            registos.filter(item => item.estado === "publicado").length;

        elemento("totalEstadoDois").textContent =
            registos.filter(item => item.estado === "rascunho").length;
    } else {
        elemento("totalEstadoUm").textContent =
            registos.filter(item => item.estado === "aberta").length;

        elemento("totalEstadoDois").textContent =
            registos.filter(item => item.estado === "resolvida").length;
    }
}

function criarBotao(texto, classe, accao) {
    const botao = criarElemento("button", classe, texto);
    botao.type = "button";
    botao.addEventListener("click", accao);
    return botao;
}

function prepararEdicao(item) {
    elemento("registoId").value = item.id;
    elemento("tituloConteudo").value = item.titulo || "";
    elemento("descricaoConteudo").value =
        ehComunicado ? item.mensagem || "" : item.descricao || "";

    if (ehComunicado) {
        elemento("prioridadeConteudo").value = item.prioridade || "normal";
        elemento("estadoComunicado").value = item.estado || "rascunho";
    } else {
        elemento("destinoOcorrencia").value = item.destino || "geral";
        elemento("apartamentoOcorrencia").value = item.apartamento || "";
        actualizarDestino();
    }

    elemento("tituloFormulario").textContent =
        ehComunicado ? "Editar comunicado" : "Editar ocorrência";

    elemento("guardarConteudo").innerHTML =
        '<i class="fas fa-save"></i> Guardar alterações';

    botaoCancelar.hidden = false;

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function limparFormulario() {
    formulario.reset();
    elemento("registoId").value = "";

    elemento("tituloFormulario").textContent =
        ehComunicado ? "Criar comunicado" : "Registar ocorrência";

    elemento("guardarConteudo").innerHTML =
        '<i class="fas fa-save"></i> Guardar';

    botaoCancelar.hidden = true;

    if (!ehComunicado) {
        actualizarDestino();
    }
}

function actualizarDestino() {
    if (ehComunicado) return;

    const destino = elemento("destinoOcorrencia").value;
    const campo = elemento("campoApartamento");
    const select = elemento("apartamentoOcorrencia");

    campo.hidden = destino !== "apartamento";
    select.required = destino === "apartamento";
}

function criarCartao(item) {
    const cartao = criarElemento("article", "conteudo-cartao");

    const topo = criarElemento("div", "conteudo-cartao-topo");
    const titulo = criarElemento("h3", "", item.titulo || "Sem título");

    const estado = criarElemento(
        "span",
        `estado-conteudo estado-${item.estado || "aberta"}`,
        (item.estado || "").replaceAll("_", " ")
    );

    topo.append(titulo, estado);
    cartao.appendChild(topo);

    const descricao = criarElemento(
        "p",
        "conteudo-cartao-descricao",
        ehComunicado ? item.mensagem : item.descricao
    );
    cartao.appendChild(descricao);

    if (ehComunicado) {
        const prioridade = criarElemento(
            "span",
            `prioridade-conteudo prioridade-${item.prioridade || "normal"}`,
            `Prioridade: ${item.prioridade || "normal"}`
        );
        cartao.appendChild(prioridade);
    } else {
        const destino = item.destino === "apartamento"
            ? `Destinado ao apartamento ${item.apartamento || ""}`
            : "Destinado a todos os moradores";

        cartao.appendChild(
            criarElemento("p", "conteudo-cartao-destino", destino)
        );
    }

    cartao.appendChild(
        criarElemento(
            "small",
            "conteudo-cartao-data",
            `Criado em: ${formatarData(item.criadoEm)}`
        )
    );

    const acoes = criarElemento("div", "conteudo-cartao-acoes");

    acoes.appendChild(
        criarBotao("Editar", "botao-acao editar", () => prepararEdicao(item))
    );

    if (ehComunicado) {
        const proximoEstado = item.estado === "publicado"
            ? "arquivado"
            : "publicado";

        acoes.appendChild(
            criarBotao(
                item.estado === "publicado" ? "Arquivar" : "Publicar",
                "botao-acao estado",
                () => actualizarEstado(item.id, proximoEstado)
            )
        );
    } else {
        const proximoEstado = item.estado === "aberta"
            ? "em_tratamento"
            : item.estado === "em_tratamento"
                ? "resolvida"
                : "aberta";

        const textoEstado = {
            aberta: "Iniciar tratamento",
            em_tratamento: "Marcar resolvida",
            resolvida: "Reabrir"
        };

        acoes.appendChild(
            criarBotao(
                textoEstado[item.estado] || "Alterar estado",
                "botao-acao estado",
                () => actualizarEstado(item.id, proximoEstado)
            )
        );
    }

    acoes.appendChild(
        criarBotao("Eliminar", "botao-acao eliminar", () => eliminarRegisto(item))
    );

    cartao.appendChild(acoes);
    return cartao;
}

function renderizarLista() {
    const pesquisa = elemento("pesquisaConteudo").value
        .trim()
        .toLocaleLowerCase("pt-AO");

    const estado = elemento("filtroEstado").value;

    const filtrados = registos.filter(item => {
        const textoPesquisa = [
            item.titulo,
            ehComunicado ? item.mensagem : item.descricao,
            item.apartamento
        ].join(" ").toLocaleLowerCase("pt-AO");

        return (!pesquisa || textoPesquisa.includes(pesquisa)) &&
            (!estado || item.estado === estado);
    });

    lista.replaceChildren();

    if (!filtrados.length) {
        lista.appendChild(
            criarElemento("div", "conteudo-vazio", "Não existem registos para apresentar.")
        );
    } else {
        filtrados.forEach(item => lista.appendChild(criarCartao(item)));
    }

    mensagemLista.textContent =
        `${filtrados.length} registo(s) apresentado(s).`;
}

async function carregarRegistos() {
    mensagemLista.textContent = "A carregar registos...";

    try {
        const dados = await chamarAPI(endpoint);
        registos = ehComunicado
            ? dados.comunicados || []
            : dados.ocorrencias || [];

        actualizarEstatisticas();
        renderizarLista();
    } catch (erro) {
        console.error("Erro ao carregar registos:", erro);
        mensagemLista.textContent = erro.message;
    }
}

async function actualizarEstado(id, estado) {
    const acao = ehComunicado
        ? estado === "publicado" ? "publicar" : "arquivar"
        : `alterar o estado para ${estado.replaceAll("_", " ")}`;

    if (!confirm(`Confirmas que pretendes ${acao} este registo?`)) return;

    try {
        const corpo = { estado };

        await chamarAPI(`${endpoint}/${encodeURIComponent(id)}`, {
            method: "PATCH",
            body: JSON.stringify(corpo)
        });

        mostrarMensagem(mensagemFormulario, "Estado actualizado com sucesso.", "sucesso");
        await carregarRegistos();
    } catch (erro) {
        mostrarMensagem(mensagemFormulario, erro.message, "erro");
    }
}

async function eliminarRegisto(item) {
    if (!confirm(`Tens a certeza de que pretendes eliminar "${item.titulo}"?`)) {
        return;
    }

    try {
        await chamarAPI(`${endpoint}/${encodeURIComponent(item.id)}`, {
            method: "DELETE"
        });

        if (elemento("registoId").value === item.id) {
            limparFormulario();
        }

        mostrarMensagem(mensagemFormulario, "Registo eliminado com sucesso.", "sucesso");
        await carregarRegistos();
    } catch (erro) {
        mostrarMensagem(mensagemFormulario, erro.message, "erro");
    }
}

formulario.addEventListener("submit", async evento => {
    evento.preventDefault();

    const id = elemento("registoId").value;

    const corpo = {
        titulo: elemento("tituloConteudo").value.trim()
    };

    if (ehComunicado) {
        corpo.mensagem = elemento("descricaoConteudo").value.trim();
        corpo.prioridade = elemento("prioridadeConteudo").value;
        corpo.estado = elemento("estadoComunicado").value;
    } else {
        corpo.descricao = elemento("descricaoConteudo").value.trim();
        corpo.destino = elemento("destinoOcorrencia").value;
        corpo.apartamento = corpo.destino === "apartamento"
            ? elemento("apartamentoOcorrencia").value
            : "";
    }

    if (!ehComunicado &&
        corpo.destino === "apartamento" &&
        !corpo.apartamento) {
        mostrarMensagem(mensagemFormulario, "Selecciona o apartamento de destino.", "erro");
        return;
    }

    try {
        botaoGuardar.disabled = true;
        mostrarMensagem(mensagemFormulario, "A guardar...", "info");

        await chamarAPI(
            id ? `${endpoint}/${encodeURIComponent(id)}` : endpoint,
            {
                method: id ? "PATCH" : "POST",
                body: JSON.stringify(corpo)
            }
        );

        mostrarMensagem(
            mensagemFormulario,
            id ? "Registo actualizado com sucesso." : "Registo criado com sucesso.",
            "sucesso"
        );

        limparFormulario();
        await carregarRegistos();
    } catch (erro) {
        mostrarMensagem(mensagemFormulario, erro.message, "erro");
    } finally {
        botaoGuardar.disabled = false;
    }
});

botaoCancelar.addEventListener("click", limparFormulario);

elemento("pesquisaConteudo").addEventListener("input", renderizarLista);
elemento("filtroEstado").addEventListener("change", renderizarLista);

if (!ehComunicado) {
    elemento("destinoOcorrencia").addEventListener("change", actualizarDestino);
}

configurarPagina();

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.replace("/");
        return;
    }

    try {
        const perfil = await validarAdministrador(user);

        if (!perfil) return;

        utilizadorActual = user;

        elemento("nomeAdministrador").textContent =
            perfil.nome || user.displayName || user.email || "Administrador";

        await carregarRegistos();
    } catch (erro) {
        console.error("Erro de autenticação:", erro);
        alert(erro.message || "Não foi possível validar a sessão administrativa.");
        await signOut(auth);
        window.location.replace("/");
    }
});

const botaoLogout = elemento("logoutBtn");

if (botaoLogout) {
    botaoLogout.addEventListener("click", async () => {
        if (!confirm("Tens a certeza de que pretendes terminar a sessão?")) return;

        try {
            botaoLogout.disabled = true;
            await signOut(auth);
            window.location.replace("/");
        } catch (erro) {
            alert("Não foi possível terminar a sessão.");
            botaoLogout.disabled = false;
        }
    });
}



