
import {
    onAuthStateChanged,
    signOut,
    getIdTokenResult
} from "firebase/auth";

import {
    doc,
    getDoc
} from "firebase/firestore";

import {
    auth,
    db
} from "../firebase/config.js";

// --------------------------------------------------
// CONFIGURAÇÃO DA API
// --------------------------------------------------

const API_BASE_URL = "https://condominio-q18.onrender.com";

// --------------------------------------------------
// ELEMENTOS
// --------------------------------------------------

const elemento = id => document.getElementById(id);

const form = elemento("formNovoAdministrador");
const lista = elemento("listaAdministradores");

const nomeInput = elemento("nomeNovoAdministrador");
const emailInput = elemento("emailNovoAdministrador");

const criarBtn = elemento("criarAdministradorBtn");
const textoCriar = elemento("textoCriar");

const mensagemGeral = elemento("mensagemGeral");

const credenciaisGeradas = elemento("credenciaisGeradas");
const credencialEmail = elemento("credencialEmail");
const credencialPassword = elemento("credencialPassword");

let utilizadorActual = null;

// --------------------------------------------------
// MENSAGENS
// --------------------------------------------------

function mostrarMensagem(texto, tipo = "success") {
    mensagemGeral.textContent = texto;
    mensagemGeral.className = `admin-message ${tipo}`;
    mensagemGeral.style.display = "block";
}

function limparMensagem() {
    mensagemGeral.textContent = "";
    mensagemGeral.className = "admin-message";
    mensagemGeral.style.display = "none";
}

// --------------------------------------------------
// CHAMADAS À API
// --------------------------------------------------

async function chamarAPI(url, opcoes = {}) {

    if (!utilizadorActual) {
        throw new Error(
            "Sessão não encontrada. Inicia sessão novamente."
        );
    }

    const token = await utilizadorActual.getIdToken(true);

    const resposta = await fetch(`${API_BASE_URL}${url}`, {
        ...opcoes,

        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`,
            ...(opcoes.headers || {})
        }
    });

    const textoResposta = await resposta.text();

    let dados = {};

    // Interpretar resposta do servidor
    if (textoResposta.trim()) {

        try {
            dados = JSON.parse(textoResposta);

        } catch (erro) {

            console.error("Resposta inválida da API:", {
                url,
                status: resposta.status,
                resposta: textoResposta
            });

            throw new Error(
                `O servidor devolveu uma resposta inválida (HTTP ${resposta.status}).`
            );
        }
    }

    // Verificar erros HTTP
    if (!resposta.ok) {

        console.error("Erro na comunicação com a API:", {
            url,
            status: resposta.status,
            dados
        });

        throw new Error(
            dados.erro ||
            dados.mensagem ||
            `Erro na comunicação com o servidor (HTTP ${resposta.status}).`
        );
    }

    return dados;
}

// --------------------------------------------------
// CREDENCIAIS
// --------------------------------------------------

function mostrarCredenciais(email, password) {

    credencialEmail.textContent = email;
    credencialPassword.textContent = password;

    credenciaisGeradas.hidden = false;

    credenciaisGeradas.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}

// --------------------------------------------------
// COPIAR CREDENCIAIS
// --------------------------------------------------

elemento("copiarCredenciaisBtn").addEventListener("click", async () => {

    const texto =
        `Condomínio Q18\n` +
        `E-mail: ${credencialEmail.textContent}\n` +
        `Palavra-passe temporária: ${credencialPassword.textContent}\n\n` +
        `Altera a palavra-passe no primeiro acesso.`;

    try {

        await navigator.clipboard.writeText(texto);

        mostrarMensagem(
            "Credenciais copiadas com sucesso."
        );

    } catch (error) {

        console.error("Erro ao copiar credenciais:", error);

        mostrarMensagem(
            "Não foi possível copiar automaticamente. Selecciona e copia os dados manualmente.",
            "error"
        );
    }
});

// --------------------------------------------------
// CRIAR ADMINISTRADOR
// --------------------------------------------------

form.addEventListener("submit", async event => {

    event.preventDefault();

    limparMensagem();

    const nome = nomeInput.value.trim();
    const email = emailInput.value.trim().toLowerCase();

    if (nome.length < 3) {

        mostrarMensagem(
            "Introduz o nome completo.",
            "error"
        );

        return;
    }

    if (!email) {

        mostrarMensagem(
            "Introduz o endereço de e-mail.",
            "error"
        );

        return;
    }

    criarBtn.disabled = true;
    textoCriar.textContent = "A criar conta...";

    try {

        const dados = await chamarAPI(
            "/api/administradores",
            {
                method: "POST",
                body: JSON.stringify({
                    nome,
                    email
                })
            }
        );

        if (!dados.palavraPasseTemporaria) {
            throw new Error(
                "A conta foi processada, mas o servidor não devolveu a palavra-passe temporária. Verifica a lista de administradores antes de repetir a operação."
            );
        }

        mostrarCredenciais(
            dados.email || email,
            dados.palavraPasseTemporaria
        );

        mostrarMensagem(
            dados.mensagem || "Administrador criado com sucesso."
        );

        form.reset();

        await carregarAdministradores();

    } catch (error) {

        console.error("Erro ao criar administrador:", error);

        mostrarMensagem(
            error.message,
            "error"
        );

    } finally {

        criarBtn.disabled = false;
        textoCriar.textContent = "Criar administrador";
    }
});

// --------------------------------------------------
// INDICADORES
// --------------------------------------------------

function actualizarIndicadores(administradores) {

    const total = administradores.length;

    const activos = administradores.filter(
        admin => admin.ativo === true
    ).length;

    const pendentes = administradores.filter(
        admin => admin.deveAlterarPassword === true
    ).length;

    elemento("totalAdministradores").textContent = total;

    elemento("administradoresActivos").textContent = activos;

    elemento("alteracaoPendente").textContent = pendentes;
}

// --------------------------------------------------
// CRIAR CÉLULAS DA TABELA
// --------------------------------------------------

function criarCelula(texto) {

    const td = document.createElement("td");

    td.textContent = texto ?? "—";

    return td;
}

// --------------------------------------------------
// ESTADO DA CONTA
// --------------------------------------------------

function criarEstado(ativo) {

    const span = document.createElement("span");

    span.className = ativo
        ? "status-pill active"
        : "status-pill inactive";

    span.textContent = ativo
        ? "Activa"
        : "Desactivada";

    return span;
}

// --------------------------------------------------
// ESTADO DA PALAVRA-PASSE
// --------------------------------------------------

function criarEstadoPassword(pendente) {

    const span = document.createElement("span");

    span.className = pendente
        ? "status-pill pending"
        : "status-pill complete";

    span.textContent = pendente
        ? "Alteração pendente"
        : "Actualizada";

    return span;
}

// --------------------------------------------------
// ACÇÕES DA TABELA
// --------------------------------------------------

function criarBotaoAcao(
    icone,
    classe,
    titulo,
    callback
) {

    const botao = document.createElement("button");

    botao.type = "button";
    botao.className = `table-action ${classe}`;
    botao.title = titulo;
    botao.setAttribute("aria-label", titulo);

    const icon = document.createElement("i");

    icon.className = icone;

    botao.appendChild(icon);

    botao.addEventListener("click", callback);

    return botao;
}

// --------------------------------------------------
// REDEFINIR PALAVRA-PASSE
// --------------------------------------------------

async function redefinirPassword(uid, nome) {

    const confirmar = window.confirm(
        `Pretendes redefinir a palavra-passe de ${nome}?`
    );

    if (!confirmar) return;

    limparMensagem();

    try {

        const dados = await chamarAPI(
            `/api/administradores/${encodeURIComponent(uid)}/redefinir-password`,
            {
                method: "POST"
            }
        );

        if (!dados.palavraPasseTemporaria) {

            throw new Error(
                "O servidor não devolveu a palavra-passe temporária."
            );
        }

        mostrarCredenciais(
            "Conta: " + nome,
            dados.palavraPasseTemporaria
        );

        mostrarMensagem(
            dados.mensagem || "Palavra-passe redefinida com sucesso."
        );

        await carregarAdministradores();

    } catch (error) {

        console.error(
            "Erro ao redefinir palavra-passe:",
            error
        );

        mostrarMensagem(
            error.message,
            "error"
        );
    }
}

// --------------------------------------------------
// ACTIVAR / DESACTIVAR ADMINISTRADOR
// --------------------------------------------------

async function alterarEstado(uid, nome, estadoActual) {

    const novoEstado = !estadoActual;

    const acao = novoEstado
        ? "activar"
        : "desactivar";

    const confirmar = window.confirm(
        `Pretendes ${acao} a conta de ${nome}?`
    );

    if (!confirmar) return;

    limparMensagem();

    try {

        const dados = await chamarAPI(
            `/api/administradores/${encodeURIComponent(uid)}/estado`,
            {
                method: "PATCH",

                body: JSON.stringify({
                    ativo: novoEstado
                })
            }
        );

        mostrarMensagem(
            dados.mensagem || `Conta ${novoEstado ? "activada" : "desactivada"} com sucesso.`
        );

        await carregarAdministradores();

    } catch (error) {

        console.error(
            "Erro ao alterar estado:",
            error
        );

        mostrarMensagem(
            error.message,
            "error"
        );
    }
}

// --------------------------------------------------
// LISTAR ADMINISTRADORES
// --------------------------------------------------

async function carregarAdministradores() {

    lista.replaceChildren();

    const carregamento = document.createElement("tr");

    const celula = criarCelula(
        "A carregar administradores..."
    );

    celula.colSpan = 5;
    celula.className = "table-empty";

    carregamento.appendChild(celula);

    lista.appendChild(carregamento);

    try {

        const dados = await chamarAPI(
            "/api/administradores"
        );

        if (!Array.isArray(dados.administradores)) {

            throw new Error(
                "A estrutura de dados recebida do servidor não é válida."
            );
        }

        const administradores = dados.administradores;

        actualizarIndicadores(administradores);

        lista.replaceChildren();

        // Nenhum administrador encontrado
        if (administradores.length === 0) {

            const linha = document.createElement("tr");

            const vazio = criarCelula(
                "Ainda não existem administradores registados."
            );

            vazio.colSpan = 5;
            vazio.className = "table-empty";

            linha.appendChild(vazio);

            lista.appendChild(linha);

            return;
        }

        // Ordenar por nome
        administradores.sort((a, b) =>
            String(a.nome || "").localeCompare(
                String(b.nome || ""),
                "pt"
            )
        );

        // Criar linhas
        administradores.forEach(admin => {

            const linha = document.createElement("tr");

            // Nome
            linha.appendChild(
                criarCelula(admin.nome)
            );

            // E-mail
            linha.appendChild(
                criarCelula(admin.email)
            );

            // Estado
            const estado = document.createElement("td");

            estado.appendChild(
                criarEstado(admin.ativo)
            );

            linha.appendChild(estado);

            // Palavra-passe
            const password = document.createElement("td");

            password.appendChild(
                criarEstadoPassword(
                    admin.deveAlterarPassword
                )
            );

            linha.appendChild(password);

            // Acções
            const acoes = document.createElement("td");

            const grupo = document.createElement("div");

            grupo.className = "table-actions";

            // Botão redefinir palavra-passe
            grupo.appendChild(
                criarBotaoAcao(
                    "fa-solid fa-key",
                    "reset",
                    "Redefinir palavra-passe",

                    () => redefinirPassword(
                        admin.uid,
                        admin.nome
                    )
                )
            );

            // Botão activar / desactivar
            grupo.appendChild(
                criarBotaoAcao(
                    admin.ativo
                        ? "fa-solid fa-user-slash"
                        : "fa-solid fa-user-check",

                    admin.ativo
                        ? "deactivate"
                        : "activate",

                    admin.ativo
                        ? "Desactivar conta"
                        : "Activar conta",

                    () => alterarEstado(
                        admin.uid,
                        admin.nome,
                        admin.ativo
                    )
                )
            );

            acoes.appendChild(grupo);

            linha.appendChild(acoes);

            lista.appendChild(linha);
        });

    } catch (error) {

        console.error(
            "Erro ao carregar administradores:",
            error
        );

        lista.replaceChildren();

        const linha = document.createElement("tr");

        const celulaErro = criarCelula(
            error.message
        );

        celulaErro.colSpan = 5;
        celulaErro.className = "table-empty";

        linha.appendChild(celulaErro);

        lista.appendChild(linha);

        mostrarMensagem(
            error.message,
            "error"
        );
    }
}

// --------------------------------------------------
// VERIFICAR SESSÃO E PERMISSÕES
// --------------------------------------------------

onAuthStateChanged(auth, async user => {

    if (!user) {

        window.location.href = "/";

        return;
    }

    utilizadorActual = user;

    try {

        const token = await getIdTokenResult(
            user,
            true
        );

        // Verificar função do utilizador
        if (token.claims.role !== "super_admin") {

            window.location.href =
                token.claims.role === "admin"
                    ? "/src/pages/admin.html"
                    : "/src/pages/painel-morador.html";

            return;
        }

        // Confirmar perfil no Firestore
        const perfilRef = doc(
            db,
            "utilizadores",
            user.uid
        );

        const perfilDoc = await getDoc(perfilRef);

        if (
            !perfilDoc.exists() ||
            perfilDoc.data().ativo !== true
        ) {

            await signOut(auth);

            window.location.href = "/";

            return;
        }

        // Mostrar nome do Super Administrador
        elemento("nomeAdministrador").textContent =
            perfilDoc.data().nome ||
            user.displayName ||
            "Super Administrador";

        // Carregar administradores
        await carregarAdministradores();

    } catch (error) {

        console.error(
            "Erro ao validar acesso:",
            error
        );

        mostrarMensagem(
            "Não foi possível validar as permissões de acesso.",
            "error"
        );
    }
});

// --------------------------------------------------
// ACTUALIZAR LISTA
// --------------------------------------------------

elemento("actualizarListaBtn").addEventListener(
    "click",
    async () => {

        limparMensagem();

        await carregarAdministradores();
    }
);

// --------------------------------------------------
// TERMINAR SESSÃO
// --------------------------------------------------

elemento("logoutBtn").addEventListener(
    "click",
    async () => {

        try {

            await signOut(auth);

            window.location.href = "/";

        } catch (error) {

            console.error(
                "Erro ao terminar sessão:",
                error
            );

            mostrarMensagem(
                "Não foi possível terminar a sessão.",
                "error"
            );
        }
    }
);

// --------------------------------------------------
// MENU MOBILE
// --------------------------------------------------

const menuToggle = elemento("menuToggle");

// O HTML actual não tem id="sidebar".
// Por isso, procuramos também pela classe .sidebar.
const sidebar =
    elemento("sidebar") ||
    document.querySelector(".sidebar");

if (menuToggle && sidebar) {

    menuToggle.addEventListener("click", () => {

        sidebar.classList.toggle("open");

    });
}

// --------------------------------------------------
// ANO ACTUAL
// --------------------------------------------------

elemento("anoActual").textContent =
    new Date().getFullYear();
