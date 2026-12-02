
import { auth, db } from "../firebase/config.js";

import {
    onAuthStateChanged,
    getIdToken,
    getIdTokenResult,
    signOut
} from "firebase/auth";

import {
    doc,
    getDocFromServer
} from "firebase/firestore";

// ======================================================
// CONFIGURAÇÕES
// ======================================================

const API_URL = "/api/contas/alterar-password";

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
    morador: "./painel-morador.html"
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
        return "./painel-morador.html";
    }

    return "./admin.html";
}

function redireccionar(role) {
    window.location.replace(obterDestino(role));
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

document.querySelectorAll(".toggle-password").forEach((botaoToggle) => {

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
});

// ======================================================
// ACTUALIZAR INDICADORES VISUAIS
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

    if (sessaoVerificada) return;

    utilizadorActual = utilizador;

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

        const erroValidacao =
            validarPassword(novaPassword);

        if (erroValidacao) {

            mostrarMensagem(erroValidacao);
            return;
        }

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

            // 1. Obter token actualizado.
            const token = await getIdToken(
                utilizadorActual,
                true
            );

            // 2. Enviar pedido para a API.
            const resposta = await fetch(API_URL, {

                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                },

                body: JSON.stringify({
                    novaPassword
                })
            });

            // 3. Interpretar resposta.
            const dados = await resposta.json().catch(
                () => ({})
            );

            // 4. Confirmar sucesso da API.
            if (
                !resposta.ok ||
                dados.sucesso !== true
            ) {

                throw new Error(
                    dados.erro ||
                    dados.mensagem ||
                    "Não foi possível alterar a palavra-passe."
                );
            }

            // 5. Renovar token e confirmar os indicadores.
            const estadoActualizado =
                await verificarEstadoConta(
                    utilizadorActual,
                    true
                );

            // 6. Confirmar os dois indicadores.
            if (
                estadoActualizado.firebasePendente ||
                estadoActualizado.firestorePendente
            ) {

                throw new Error(
                    "A palavra-passe foi processada, mas os indicadores de alteração obrigatória ainda não foram actualizados. Contacta a administração."
                );
            }

            // 7. Limpar campos.
            if (passwordInput) {
                passwordInput.value = "";
            }

            if (confirmarInput) {
                confirmarInput.value = "";
            }

            actualizarIndicadores();

            // 8. Mostrar sucesso.
            mostrarMensagem(
                dados.mensagem ||
                "Palavra-passe alterada com sucesso!",
                "sucesso"
            );

            if (textoBotao) {
                textoBotao.textContent = "Alteração concluída";
            }

            // 9. Redireccionar.
            setTimeout(() => {

                redireccionar(
                    estadoActualizado.role
                );

            }, 1200);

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

            if (botao) {
                botao.disabled = false;
            }

            if (textoBotao) {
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
// ESTADO INICIAL DOS INDICADORES
// ======================================================

actualizarIndicadores();
