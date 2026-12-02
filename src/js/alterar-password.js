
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

const API_URL = "/api/contas/alterar-password";

const form = document.getElementById("formAlterarPassword");
const passwordInput = document.getElementById("novaPassword");
const confirmarInput = document.getElementById("confirmarPassword");
const mensagem = document.getElementById("mensagem");
const botao = document.getElementById("alterarPasswordBtn");

let utilizadorActual = null;
let envioEmCurso = false;
let sessaoVerificada = false;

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
    const parametros = new URLSearchParams(window.location.search);
    const destino = parametros.get("returnTo");

    if (destino && destinosPermitidos[destino]) {
        return destinosPermitidos[destino];
    }

    if (role === "resident") {
        return "./painel-morador.html";
    }

    return "./admin.html";
}

function mostrarMensagem(texto, tipo = "erro") {
    if (!mensagem) {
        alert(texto);
        return;
    }

    mensagem.textContent = texto;
    mensagem.className = `mensagem ${tipo}`;
    mensagem.style.display = "block";
}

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

// Verificar os dois indicadores de alteração obrigatória.
async function verificarEstadoConta(utilizador, forcarToken = false) {
    const tokenResult = await getIdTokenResult(utilizador, forcarToken);

    const perfilRef = doc(db, "utilizadores", utilizador.uid);
    const perfilSnapshot = await getDoc(perfilRef);

    if (!perfilSnapshot.exists()) {
        throw new Error("O perfil desta conta não foi encontrado.");
    }

    const perfil = perfilSnapshot.data();

    const role = tokenResult.claims.role || perfil.role;

    const firebasePendente =
        tokenResult.claims.mustChangePassword === true;

    const firestorePendente =
        perfil.deveAlterarPassword === true;

    return {
        role,
        firebasePendente,
        firestorePendente,
        pendente: firebasePendente || firestorePendente
    };
}

function redireccionar(role) {
    window.location.replace(obterDestino(role));
}

// Verificar a sessão.
onAuthStateChanged(auth, async (utilizador) => {
    if (!utilizador) {
        window.location.replace("../../index.html");
        return;
    }

    if (sessaoVerificada) return;

    utilizadorActual = utilizador;

    try {
        const estado = await verificarEstadoConta(utilizador, true);

        if (!["super_admin", "admin", "resident"].includes(estado.role)) {
            throw new Error("Esta conta não tem autorização para continuar.");
        }

        sessaoVerificada = true;

        // Só sair desta página quando os dois indicadores estiverem resolvidos.
        if (!estado.pendente) {
            redireccionar(estado.role);
            return;
        }

    } catch (erro) {
        console.error("Erro ao verificar conta:", erro);
        mostrarMensagem(
            erro.message || "Não foi possível validar a tua conta."
        );
    }
});

// Submeter alteração.
if (form) {
    form.addEventListener("submit", async (evento) => {
        evento.preventDefault();

        if (envioEmCurso) return;

        if (!utilizadorActual || !sessaoVerificada) {
            mostrarMensagem("Aguarda pela validação da tua sessão.");
            return;
        }

        const novaPassword = passwordInput?.value || "";
        const confirmarPassword = confirmarInput?.value || "";

        const erroValidacao = validarPassword(novaPassword);

        if (erroValidacao) {
            mostrarMensagem(erroValidacao);
            return;
        }

        if (novaPassword !== confirmarPassword) {
            mostrarMensagem("As palavras-passe não coincidem.");
            return;
        }

        envioEmCurso = true;

        if (botao) {
            botao.disabled = true;
            botao.textContent = "A actualizar...";
        }

        try {
            const token = await getIdToken(utilizadorActual, true);

            const resposta = await fetch(API_URL, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({ novaPassword })
            });

            const dados = await resposta.json().catch(() => ({}));

            if (!resposta.ok) {
                throw new Error(
                    dados.erro ||
                    dados.mensagem ||
                    "Não foi possível alterar a palavra-passe."
                );
            }

            // Renovar token e confirmar o estado real das duas fontes.
            const estadoActualizado = await verificarEstadoConta(
                utilizadorActual,
                true
            );

            if (estadoActualizado.pendente) {
                throw new Error(
                    "A palavra-passe foi processada, mas os indicadores de alteração obrigatória ainda não foram actualizados. Contacta a administração."
                );
            }

            if (passwordInput) passwordInput.value = "";
            if (confirmarInput) confirmarInput.value = "";

            mostrarMensagem(
                dados.mensagem || "Palavra-passe alterada com sucesso!",
                "sucesso"
            );

            setTimeout(() => {
                redireccionar(estadoActualizado.role);
            }, 900);

        } catch (erro) {
            console.error("Erro ao alterar palavra-passe:", erro);
            mostrarMensagem(erro.message || "Ocorreu um erro inesperado.");

            envioEmCurso = false;

            if (botao) {
                botao.disabled = false;
                botao.textContent = "Alterar palavra-passe";
            }
        }
    });
}

// Terminar sessão.
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    await signOut(auth);
    window.location.replace("../../index.html");
});
