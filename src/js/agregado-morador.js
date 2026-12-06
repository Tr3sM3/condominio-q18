import { API_BASE } from "./api-config.js";
import { auth } from "../firebase/config.js";

import {
    onAuthStateChanged
} from "firebase/auth";

const $ = (id) => document.getElementById(id);

const form = $("formAgregado");
const lista = $("listaAgregado");
const mensagem = $("mensagemAgregado");

let membroEmEdicao = null;
let membros = [];

function mostrarMensagem(texto, tipo = "sucesso") {
    mensagem.textContent = texto;
    mensagem.className = `agregado-mensagem ${tipo}`;
}

function limparMensagem() {
    mensagem.textContent = "";
    mensagem.className = "agregado-mensagem";
}

async function chamarAPI(caminho, metodo = "GET", dados = null) {
    if (!auth.currentUser) {
        throw new Error("A sessão terminou. Inicia sessão novamente.");
    }

    const token = await auth.currentUser.getIdToken(true);

    const opcoes = {
        method: metodo,
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        }
    };

    if (dados !== null) {
        opcoes.body = JSON.stringify(dados);
    }

    const resposta = await fetch(`${API_BASE}/agregados${caminho}`, opcoes);

    const texto = await resposta.text();
    let resultado = {};

    try {
        resultado = texto ? JSON.parse(texto) : {};
    } catch {
        throw new Error("O servidor devolveu uma resposta inválida.");
    }

    if (!resposta.ok || resultado.sucesso === false) {
        throw new Error(
            resultado.erro ||
            resultado.mensagem ||
            `Não foi possível concluir a operação (${resposta.status}).`
        );
    }

    return resultado;
}

function criarElemento(tag, classe, texto) {
    const elemento = document.createElement(tag);

    if (classe) elemento.className = classe;
    if (texto !== undefined) elemento.textContent = texto;

    return elemento;
}

function apresentarLista() {
    lista.replaceChildren();

    $("totalAgregado").textContent = String(membros.length);

    if (membros.length === 0) {
        const vazio = criarElemento("div", "empty-state");
        const icone = criarElemento("i", "fa-solid fa-people-group");
        const titulo = criarElemento("strong", "", "Ainda não existem membros registados.");
        const descricao = criarElemento("p", "", "Utiliza o formulário acima para adicionar o primeiro membro do teu agregado.");

        vazio.append(icone, titulo, descricao);
        lista.appendChild(vazio);
        return;
    }

    membros.forEach(membro => {
        const cartao = criarElemento("article", "agregado-membro");

        const informacao = criarElemento("div", "agregado-membro-info");
        const nome = criarElemento("strong", "agregado-membro-nome", membro.nome);
        const parentesco = criarElemento("span", "agregado-parentesco", membro.parentesco);

        const detalhes = criarElemento("div", "agregado-detalhes");
        const nascimento = criarElemento(
            "span",
            "",
            `Nascimento: ${membro.dataNascimento}`
        );

        const telefone = criarElemento(
            "span",
            "",
            membro.telefone ? `Contacto: ${membro.telefone}` : "Sem contacto indicado"
        );

        detalhes.append(nascimento, telefone);
        informacao.append(nome, parentesco, detalhes);

        const acoes = criarElemento("div", "agregado-membro-acoes");

        const editar = criarElemento("button", "agregado-btn-edit", "Editar");
        editar.type = "button";
        editar.dataset.acao = "editar";
        editar.dataset.id = membro.id;

        const remover = criarElemento("button", "agregado-btn-delete", "Remover");
        remover.type = "button";
        remover.dataset.acao = "remover";
        remover.dataset.id = membro.id;

        acoes.append(editar, remover);
        cartao.append(informacao, acoes);
        lista.appendChild(cartao);
    });
}

async function carregarMembros() {
    lista.textContent = "A carregar membros...";

    const resultado = await chamarAPI("/");
    membros = Array.isArray(resultado.membros) ? resultado.membros : [];

    apresentarLista();
}

function limparFormulario() {
    form.reset();
    $("membroId").value = "";
    membroEmEdicao = null;

    $("guardarMembro").innerHTML =
        '<i class="fa-solid fa-plus"></i> Adicionar membro';

    $("cancelarEdicao").hidden = true;
    limparMensagem();
}

function prepararEdicao(membro) {
    membroEmEdicao = membro.id;

    $("membroId").value = membro.id;
    $("nomeMembro").value = membro.nome || "";
    $("parentescoMembro").value = membro.parentesco || "";
    $("nascimentoMembro").value = membro.dataNascimento || "";
    $("telefoneMembro").value = membro.telefone || "";

    $("guardarMembro").innerHTML =
        '<i class="fa-solid fa-floppy-disk"></i> Guardar alterações';

    $("cancelarEdicao").hidden = false;

    mostrarMensagem("Estás a editar os dados deste membro.", "info");

    form.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}

form.addEventListener("submit", async evento => {
    evento.preventDefault();
    limparMensagem();

    const botao = $("guardarMembro");
    botao.disabled = true;

    const dados = {
        nome: $("nomeMembro").value.trim(),
        parentesco: $("parentescoMembro").value.trim(),
        dataNascimento: $("nascimentoMembro").value,
        telefone: $("telefoneMembro").value.trim()
    };

    try {
        if (membroEmEdicao) {
            await chamarAPI(`/${encodeURIComponent(membroEmEdicao)}`, "PATCH", dados);
            mostrarMensagem("Dados do membro actualizados com sucesso.");
        } else {
            await chamarAPI("/", "POST", dados);
            mostrarMensagem("Membro adicionado ao agregado familiar.");
        }

        limparFormulario();
        await carregarMembros();

    } catch (erro) {
        mostrarMensagem(erro.message, "erro");
    } finally {
        botao.disabled = false;
    }
});

$("cancelarEdicao").addEventListener("click", limparFormulario);

lista.addEventListener("click", async evento => {
    const botao = evento.target.closest("button[data-acao]");

    if (!botao) return;

    const membro = membros.find(item => item.id === botao.dataset.id);

    if (!membro) return;

    if (botao.dataset.acao === "editar") {
        prepararEdicao(membro);
        return;
    }

    if (botao.dataset.acao === "remover") {
        const confirmar = window.confirm(
            `Queres realmente remover ${membro.nome} do teu agregado familiar?`
        );

        if (!confirmar) return;

        botao.disabled = true;

        try {
            await chamarAPI(`/${encodeURIComponent(membro.id)}`, "DELETE");
            mostrarMensagem("Membro removido com sucesso.");
            await carregarMembros();

            if (membroEmEdicao === membro.id) {
                limparFormulario();
            }
        } catch (erro) {
            mostrarMensagem(erro.message, "erro");
            botao.disabled = false;
        }
    }
});

onAuthStateChanged(auth, async utilizador => {
    if (!utilizador) return;

    try {
        const token = await utilizador.getIdTokenResult(true);

        if (token.claims.role !== "resident") {
            lista.textContent = "Esta funcionalidade está disponível apenas para moradores.";
            return;
        }

        await carregarMembros();

    } catch (erro) {
        console.error("Erro no agregado familiar:", erro);
        lista.textContent = erro.message || "Não foi possível carregar o agregado familiar.";
    }
});
