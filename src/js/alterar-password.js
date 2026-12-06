import { API_BASE } from "./api-config.js";

import { auth, db } from "../firebase/config.js";

import {
    onAuthStateChanged,
    getIdToken,
    getIdTokenResult
} from "firebase/auth";

import {
    doc,
    getDocFromServer
} from "firebase/firestore";

// ======================================================
// CONFIGURAÇÕES
// ======================================================

// API publicada no Render
const API_URL = `${API_BASE}/contas/alterar-password`;

// Elementos HTML
const form = document.getElementById("formAlterarPassword");

const passwordInput = document.getElementById("novaPassword");
const confirmarInput = document.getElementById("confirmarPassword");

const mensagem = document.getElementById("mensagem");
const botao = document.getElementById("btnAlterar");
const textoBotao = document.getElementById("textoBotao");

const regraTamanho = document.getElementById("regraTamanho");
const regraMaiuscula = document.getElementById("regraMaiuscula");
const regraMinuscula = document.getElementById("regraMinuscula");
const regraNumero = document.getElementById("regraNumero");

let utilizadorActual = null;
let envioEmCurso = false;
let sessaoVerificada = false;

// ======================================================
// DESTINOS PERMITIDOS
// ======================================================

const destinosPermitidos = {
    quotas: "./quotas.html",
    admin: "./admin.html",
    moradores: "./moradores.html",
    apartamentos: "./apartamentos.html",
    actividades: "./actividades.html",
    administradores: "./administradores.html",
    morador: "./painel-moradores.html"
};

function obterDestino(role) {

    const parametros = new URLSearchParams(
        window.location.search
    );

    const destino = parametros.get("returnTo");

    if (destino && destinosPermitidos[destino]) {
        return destinosPermitidos[destino];
    }

    if (role === "resident") {
        return "./painel-moradores.html";
    }

    return "./admin.html";
}

function redireccionar(role) {

    window.location.replace(
        obterDestino(role)
    );
}

// ======================================================
// MENSAGENS
// ======================================================

function mostrarMensagem(texto, tipo = "erro") {

    if (!mensagem) {
        alert(texto);
        return;
    }

    mensagem.textContent = texto;
    mensagem.className = `message ${tipo}`;
    mensagem.style.display = "block";
}

function limparMensagem() {

    if (!mensagem) return;

    mensagem.textContent = "";
    mensagem.style.display = "none";
}

// ======================================================
// MOSTRAR / OCULTAR PALAVRA-PASSE
// ======================================================

document.querySelectorAll(".toggle-password").forEach(
    (botaoToggle) => {

        botaoToggle.addEventListener("click", () => {

            const target = document.getElementById(
                botaoToggle.dataset.target
            );

            if (!target) return;

            const mostrar = target.type === "password";

            target.type = mostrar ? "text" : "password";

            botaoToggle.innerHTML = mostrar
                ? '<i class="fa-solid fa-eye-slash"></i>'
                : '<i class="fa-solid fa-eye"></i>';

            botaoToggle.setAttribute(
                "aria-label",
                mostrar
                    ? "Ocultar palavra-passe"
                    : "Mostrar palavra-passe"
            );
        });
    }
);

// ======================================================
// INDICADORES VISUAIS
// ======================================================

function actualizarRegra(elemento, cumprida) {

    if (!elemento) return;

    const icone = elemento.querySelector("i");

    elemento.classList.toggle("valid", cumprida);
    elemento.classList.toggle("invalid", !cumprida);

    if (icone) {

        icone.className = cumprida
            ? "fa-solid fa-circle-check"
            : "fa-regular fa-circle";
    }
}

function actualizarIndicadores() {

    const password = passwordInput?.value || "";

    actualizarRegra(
        regraTamanho,
        password.length >= 10 && password.length <= 128
    );

    actualizarRegra(
        regraMaiuscula,
        /[A-Z]/.test(password)
    );

    actualizarRegra(
        regraMinuscula,
        /[a-z]/.test(password)
    );

    actualizarRegra(
        regraNumero,
        /[0-9]/.test(password)
    );
}

passwordInput?.addEventListener(
    "input",
    actualizarIndicadores
);

// ======================================================
// VALIDAR PALAVRA-PASSE
// ======================================================

function validarPassword(password) {

    if (password.length < 10) {
        return "A palavra-passe deve ter pelo menos 10 caracteres.";
    }

    if (password.length > 128) {
        return "A palavra-passe não pode ultrapassar 128 caracteres.";
    }

    if (!/[A-Z]/.test(password)) {
        return "Inclui pelo menos uma letra maiúscula.";
    }

    if (!/[a-z]/.test(password)) {
        return "Inclui pelo menos uma letra minúscula.";
    }

    if (!/[0-9]/.test(password)) {
        return "Inclui pelo menos um número.";
    }

    return null;
}

// ======================================================
// VERIFICAR ESTADO DA CONTA
// ======================================================

async function verificarEstadoConta(
    utilizador,
    forcarToken = false
) {

    if (!utilizador) {
        throw new Error("Utilizador não autenticado.");
    }

    const tokenResult = await getIdTokenResult(
        utilizador,
        forcarToken
    );

    const perfilRef = doc(
        db,
        "utilizadores",
        utilizador.uid
    );

    const perfilSnapshot = await getDocFromServer(
        perfilRef
    );

    if (!perfilSnapshot.exists()) {

        throw new Error(
            "O perfil desta conta não foi encontrado."
        );
    }

    const perfil = perfilSnapshot.data();
    const claims = tokenResult.claims || {};

    const role = claims.role || perfil.role;

    const firebasePendente =
        claims.mustChangePassword === true;

    const firestorePendente =
        perfil.deveAlterarPassword === true;

    return {
        role,
        firebasePendente,
        firestorePendente,
        pendente:
            firebasePendente || firestorePendente
    };
}

// ======================================================
// VERIFICAR SESSÃO
// ======================================================

onAuthStateChanged(auth, async (utilizador) => {

    if (!utilizador) {

        window.location.replace("../../index.html");
        return;
    }

    utilizadorActual = utilizador;

    if (sessaoVerificada) return;

    try {

        const estado = await verificarEstadoConta(
            utilizador,
            true
        );

        const rolesPermitidas = [
            "super_admin",
            "admin",
            "resident"
        ];

        if (!rolesPermitidas.includes(estado.role)) {

            throw new Error(
                "Esta conta não tem autorização para continuar."
            );
        }

        sessaoVerificada = true;

        if (!estado.pendente) {

            redireccionar(estado.role);
            return;
        }

    } catch (erro) {

        console.error(
            "Erro ao verificar conta:",
            erro
        );

        mostrarMensagem(
            erro.message ||
            "Não foi possível validar a tua conta."
        );
    }
});

// ======================================================
// SUBMETER ALTERAÇÃO
// ======================================================

if (form) {

    form.addEventListener("submit", async (evento) => {

        evento.preventDefault();

        if (envioEmCurso) return;

        limparMensagem();

        if (!utilizadorActual || !sessaoVerificada) {

            mostrarMensagem(
                "Aguarda pela validação da tua sessão."
            );

            return;
        }

        const novaPassword =
            passwordInput?.value || "";

        const confirmarPassword =
            confirmarInput?.value || "";

        // Validar palavra-passe
        const erroValidacao =
            validarPassword(novaPassword);

        if (erroValidacao) {

            mostrarMensagem(erroValidacao);
            return;
        }

        // Confirmar palavra-passe
        if (novaPassword !== confirmarPassword) {

            mostrarMensagem(
                "As palavras-passe não coincidem."
            );

            return;
        }

        envioEmCurso = true;

        if (botao) {
            botao.disabled = true;
        }

        if (textoBotao) {
            textoBotao.textContent = "A actualizar...";
        }

        try {

            // 1. Confirmar que a sessão continua activa
            if (auth.currentUser?.uid !== utilizadorActual.uid) {
                throw new Error(
                    "A sessão expirou. Inicia sessão novamente."
                );
            }

            // 2. Obter token Firebase actualizado
            const token = await getIdToken(
                utilizadorActual,
                true
            );

            if (!token) {
                throw new Error(
                    "Não foi possível obter o token de autenticação."
                );
            }

            // 3. Enviar pedido directamente para o Render
            const resposta = await fetch(API_URL, {

                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },

                body: JSON.stringify({
                    novaPassword: novaPassword
                })
            });

            // 4. Ler resposta do servidor
            const respostaTexto = await resposta.text();

            let dados = {};

            try {

                dados = respostaTexto
                    ? JSON.parse(respostaTexto)
                    : {};

            } catch {

                console.error(
                    "Resposta inválida da API:",
                    respostaTexto
                );

                throw new Error(
                    "O servidor devolveu uma resposta inválida."
                );
            }

            console.log(
                "Estado HTTP da API:",
                resposta.status
            );

            console.log(
                "Resposta da API:",
                dados
            );

            // 5. Verificar resultado
            if (!resposta.ok || dados.sucesso !== true) {

                throw new Error(
                    dados.erro ||
                    dados.mensagem ||
                    `Não foi possível alterar a palavra-passe. Erro HTTP ${resposta.status}.`
                );
            }

            // 6. Actualizar token para receber os novos custom claims
            await getIdToken(
                utilizadorActual,
                true
            );

            // 7. Confirmar actualização dos indicadores
            const estadoActualizado =
                await verificarEstadoConta(
                    utilizadorActual,
                    true
                );

            if (
                estadoActualizado.firebasePendente ||
                estadoActualizado.firestorePendente
            ) {

                throw new Error(
                    "A alteração foi processada, mas a confirmação dos indicadores ainda está pendente. Aguarda alguns instantes e tenta novamente."
                );
            }

            // 8. Limpar campos
            if (passwordInput) {
                passwordInput.value = "";
            }

            if (confirmarInput) {
                confirmarInput.value = "";
            }

            actualizarIndicadores();

            // 9. Mostrar sucesso
            mostrarMensagem(
                dados.mensagem ||
                "Palavra-passe alterada com sucesso!",
                "sucesso"
            );

            if (textoBotao) {
                textoBotao.textContent = "Alteração concluída";
            }

            // 10. Encaminhar para o painel correspondente
            setTimeout(() => {

                redireccionar(
                    estadoActualizado.role
                );

            }, 1500);

        } catch (erro) {

            console.error(
                "Erro ao alterar palavra-passe:",
                erro
            );

            mostrarMensagem(
                erro.message ||
                "Ocorreu um erro inesperado."
            );

        } finally {

            envioEmCurso = false;

            // Não reactivar o botão durante a navegação de sucesso
            if (botao && textoBotao?.textContent !== "Alteração concluída") {
                botao.disabled = false;
            }

            if (textoBotao && textoBotao.textContent !== "Alteração concluída") {
                textoBotao.textContent =
                    "Guardar nova palavra-passe";
            }
        }
    });

} else {

    console.error(
        "Formulário #formAlterarPassword não encontrado."
    );
}

// ======================================================
// ESTADO INICIAL
// ======================================================

actualizarIndicadores();

