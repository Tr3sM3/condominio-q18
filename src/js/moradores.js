
import {
    onAuthStateChanged,
    getIdToken,
    signOut
} from "firebase/auth";

import {
    collection,
    getDocs,
    query,
    where
} from "firebase/firestore";

import { auth, db } from "../firebase/config.js";

const lista = document.getElementById("listaMoradores");
const mensagem = document.getElementById("mensagemMoradores");
const pesquisa = document.getElementById("pesquisaMorador");
const formulario = document.getElementById("formNovoMorador");
const botaoCriar = document.getElementById("criarMoradorBtn");
const mensagemCriacao = document.getElementById("mensagemCriacao");
const selectApartamento = document.getElementById("apartamentoNovoMorador");
const credenciais = document.getElementById("credenciaisGeradas");

let moradores = [];
let utilizadorActual = null;

function criarCelula(valor) {
    const td = document.createElement("td");
    td.textContent = valor;
    return td;
}

async function chamarAPI(url, opcoes = {}) {
    if (!utilizadorActual) {
        throw new Error("Sessão administrativa não encontrada.");
    }

    const token = await getIdToken(utilizadorActual, true);

    const resposta = await fetch(url, {
        ...opcoes,
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`,
            ...(opcoes.headers || {})
        }
    });

    const dados = await resposta.json().catch(() => ({}));

    if (!resposta.ok) {
        throw new Error(dados.erro || "Não foi possível concluir a operação.");
    }

    return dados;
}

function actualizarIndicadores() {
    const total = moradores.length;
    const activas = moradores.filter(item => item.ativo !== false).length;
    const desactivadas = total - activas;
    const pendentes = moradores.filter(
        item => item.deveAlterarPassword === true
    ).length;

    document.getElementById("totalMoradores").textContent = total;
    document.getElementById("contasActivas").textContent = activas;
    document.getElementById("contasDesactivadas").textContent = desactivadas;
    document.getElementById("alteracaoPendente").textContent = pendentes;
}

function mostrarMoradores(filtro = "") {
    const termo = filtro.trim().toLowerCase();

    const filtrados = moradores.filter(morador => {
        const nome = (morador.nome || "").toLowerCase();
        const apartamento = (morador.apartamento || "").toLowerCase();

        return nome.includes(termo) || apartamento.includes(termo);
    });

    lista.replaceChildren();

    if (filtrados.length === 0) {
        mensagem.textContent = "Nenhum morador encontrado.";
        return;
    }

    mensagem.textContent = `${filtrados.length} morador(es) encontrado(s).`;

    filtrados.forEach(morador => {
        const linha = document.createElement("tr");

        linha.appendChild(criarCelula(morador.nome || "Nome não indicado"));
        linha.appendChild(criarCelula(morador.apartamento || "Não associado"));

        const estado = document.createElement("td");
        const badge = document.createElement("span");

        badge.className = morador.ativo === false
            ? "resident-status inactive"
            : "resident-status active";

        badge.textContent = morador.ativo === false
            ? "Desactivada"
            : "Activa";

        estado.appendChild(badge);

        const password = document.createElement("td");
        password.textContent = morador.deveAlterarPassword === true
            ? "Alteração pendente"
            : "Actualizada";

        const acoes = document.createElement("td");
        acoes.className = "table-actions";

        const botaoReset = document.createElement("button");
        botaoReset.type = "button";
        botaoReset.className = "action-button reset-button";
        botaoReset.textContent = "Redefinir palavra-passe";
        botaoReset.addEventListener("click", () => {
            redefinirPassword(morador);
        });

        const botaoEstado = document.createElement("button");
        botaoEstado.type = "button";
        botaoEstado.className = "action-button toggle-button";
        botaoEstado.textContent = morador.ativo === false
            ? "Activar"
            : "Desactivar";

        botaoEstado.addEventListener("click", () => {
            alterarEstado(morador);
        });

        acoes.append(botaoReset, botaoEstado);
        linha.append(estado, password, acoes);
        lista.appendChild(linha);
    });
}

async function carregarMoradores() {
    mensagem.textContent = "A carregar moradores...";

    try {
        const consulta = query(
            collection(db, "utilizadores"),
            where("role", "==", "resident")
        );

        const resultado = await getDocs(consulta);

        moradores = resultado.docs.map(documento => ({
            id: documento.id,
            ...documento.data()
        }));

        moradores.sort((a, b) =>
            (a.apartamento || "").localeCompare(
                b.apartamento || "",
                undefined,
                { numeric: true }
            )
        );

        actualizarIndicadores();
        mostrarMoradores(pesquisa.value);

    } catch (error) {
        console.error("Erro ao carregar moradores:", error);
        mensagem.textContent =
            "Não foi possível consultar os moradores. Verifica as regras do Firestore.";
    }
}

async function carregarApartamentosDisponiveis() {
    const resultado = await getDocs(collection(db, "apartamentos"));

    const disponiveis = resultado.docs
        .map(documento => ({
            id: documento.id,
            ...documento.data()
        }))
        .filter(apartamento =>
            !apartamento.moradorUid &&
            apartamento.estado === "disponivel"
        )
        .sort((a, b) =>
            a.id.localeCompare(b.id, undefined, { numeric: true })
        );

    selectApartamento.replaceChildren();

    const opcaoInicial = document.createElement("option");
    opcaoInicial.value = "";
    opcaoInicial.textContent = "Seleccionar apartamento";
    selectApartamento.appendChild(opcaoInicial);

    disponiveis.forEach(apartamento => {
        const opcao = document.createElement("option");
        opcao.value = apartamento.id;
        opcao.textContent = apartamento.id;
        selectApartamento.appendChild(opcao);
    });
}

function mostrarCredenciais(identificador, password) {
    document.getElementById("credencialIdentificador").textContent =
        identificador;

    document.getElementById("credencialPassword").textContent = password;

    credenciais.classList.add("show");
    credenciais.scrollIntoView({ behavior: "smooth", block: "center" });
}

formulario.addEventListener("submit", async event => {
    event.preventDefault();

    const nome = document.getElementById("nomeNovoMorador").value.trim();
    const apartamento = selectApartamento.value;

    if (!nome || !apartamento) {
        mensagemCriacao.textContent =
            "Preenche o nome e selecciona um apartamento.";
        return;
    }

    botaoCriar.disabled = true;
    botaoCriar.textContent = "A criar conta...";
    mensagemCriacao.textContent = "";
    credenciais.classList.remove("show");

    try {
        const resultado = await chamarAPI("/api/moradores", {
            method: "POST",
            body: JSON.stringify({ nome, apartamento })
        });

        mensagemCriacao.textContent = resultado.mensagem;

        mostrarCredenciais(
            resultado.identificador,
            resultado.palavraPasseTemporaria
        );

        formulario.reset();

        await Promise.all([
            carregarMoradores(),
            carregarApartamentosDisponiveis()
        ]);

    } catch (error) {
        console.error(error);
        mensagemCriacao.textContent = error.message;
    } finally {
        botaoCriar.disabled = false;
        botaoCriar.innerHTML =
            '<i class="fas fa-user-plus"></i> Criar conta';
    }
});

async function redefinirPassword(morador) {
    const confirmar = window.confirm(
        `Queres gerar uma nova palavra-passe temporária para ${morador.nome} (${morador.apartamento})?`
    );

    if (!confirmar) return;

    try {
        const resultado = await chamarAPI(
            `/api/moradores/${encodeURIComponent(morador.id)}/redefinir-password`,
            { method: "POST", body: JSON.stringify({}) }
        );

        mostrarCredenciais(
            morador.apartamento,
            resultado.palavraPasseTemporaria
        );

        alert(
            "Palavra-passe redefinida. Entrega a nova credencial ao morador por um canal seguro."
        );

        await carregarMoradores();

    } catch (error) {
        console.error(error);
        alert(error.message);
    }
}

async function alterarEstado(morador) {
    const novoEstado = morador.ativo === false;

    const acao = novoEstado ? "activar" : "desactivar";

    const confirmar = window.confirm(
        `Tens a certeza de que pretendes ${acao} a conta de ${morador.nome}?`
    );

    if (!confirmar) return;

    try {
        const resultado = await chamarAPI(
            `/api/moradores/${encodeURIComponent(morador.id)}/estado`,
            {
                method: "PATCH",
                body: JSON.stringify({ ativo: novoEstado })
            }
        );

        alert(resultado.mensagem);
        await carregarMoradores();

    } catch (error) {
        console.error(error);
        alert(error.message);
    }
}

document.getElementById("copiarCredenciaisBtn")
    .addEventListener("click", async () => {
        const identificador =
            document.getElementById("credencialIdentificador").textContent;

        const password =
            document.getElementById("credencialPassword").textContent;

        try {
            await navigator.clipboard.writeText(
                `Identificador: ${identificador}\nPalavra-passe temporária: ${password}`
            );

            alert("Credenciais copiadas.");
        } catch {
            alert("Não foi possível copiar automaticamente. Selecciona e copia as credenciais.");
        }
    });

pesquisa.addEventListener("input", () => {
    mostrarMoradores(pesquisa.value);
});

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.replace("/");
        return;
    }

    try {
        const token = await user.getIdTokenResult(true);
        const role = token.claims.role;

        if (!["super_admin", "admin"].includes(role)) {
            await signOut(auth);
            window.location.replace("/");
            return;
        }

        utilizadorActual = user;

        document.getElementById("nomeAdministrador").textContent =
            user.displayName || user.email || "Administrador";

        await Promise.all([
            carregarMoradores(),
            carregarApartamentosDisponiveis()
        ]);

    } catch (error) {
        console.error("Erro de autenticação:", error);
        alert("Não foi possível validar a sessão administrativa.");
        await signOut(auth);
        window.location.replace("/");
    }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
    await signOut(auth);
    window.location.replace("/");
});
