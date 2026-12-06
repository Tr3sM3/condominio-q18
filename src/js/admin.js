
import { auth, db } from "../firebase/config.js";

import {
    onAuthStateChanged,
    signOut
} from "firebase/auth";

import {
    collection,
    doc,
    getDoc,
    getDocs
} from "firebase/firestore";

/* =========================================
   CONFIGURAÇÕES
========================================= */

const LOGIN_URL = "/index.html";
const ALTERAR_PASSWORD_URL = "/src/pages/alterar-password.html";

const elementos = {
    nomeAdministrador: document.getElementById("nomeAdministrador"),
    totalApartamentos: document.getElementById("totalApartamentos"),
    totalMoradores: document.getElementById("totalMoradores"),
    totalAdministradores: document.getElementById("totalAdministradores"),
    estadoPainel: document.getElementById("estadoPainel"),
    logoutBtn: document.getElementById("logoutBtn")
};

let inicializacaoEmCurso = false;

/* =========================================
   MENSAGENS DO PAINEL
========================================= */

function mostrarEstado(mensagem, tipo = "info") {
    if (!elementos.estadoPainel) {
        console.warn("Elemento estadoPainel não encontrado.");
        return;
    }

    elementos.estadoPainel.textContent = mensagem;
    elementos.estadoPainel.dataset.tipo = tipo;
}

/* =========================================
   FORMATAÇÃO DOS NÚMEROS
========================================= */

function apresentarNumero(elemento, valor) {
    if (!elemento) {
        console.warn("Elemento de estatística não encontrado.");
        return;
    }

    elemento.textContent = Number(valor).toLocaleString("pt-AO");
}

/* =========================================
   OBTER PERFIL DO UTILIZADOR
========================================= */

async function obterPerfil(uid) {
    const referencia = doc(db, "utilizadores", uid);
    const resultado = await getDoc(referencia);

    if (!resultado.exists()) {
        throw new Error(
            "O perfil do administrador não foi encontrado na colecção utilizadores."
        );
    }

    return resultado.data();
}

/* =========================================
   VALIDAR ADMINISTRADOR
========================================= */

async function validarAdministrador(user) {
    const token = await user.getIdTokenResult(true);
    const perfil = await obterPerfil(user.uid);

    const papelToken = token.claims.role;
    const papelPerfil = perfil.role;

    const autorizado =
        papelToken === "super_admin" ||
        papelToken === "admin" ||
        papelPerfil === "super_admin" ||
        papelPerfil === "admin";

    if (!autorizado) {
        throw new Error(
            "Não tens autorização para aceder ao painel administrativo."
        );
    }

    if (perfil.ativo === false || perfil.activo === false) {
        throw new Error("Esta conta encontra-se desactivada.");
    }

    const deveAlterarPassword =
        token.claims.mustChangePassword === true ||
        perfil.deveAlterarPassword === true;

    if (deveAlterarPassword) {
        window.location.replace(ALTERAR_PASSWORD_URL);
        return null;
    }

    return perfil;
}

/* =========================================
   APRESENTAR NOME DO ADMINISTRADOR
========================================= */

function apresentarAdministrador(user, perfil) {
    if (!elementos.nomeAdministrador) {
        console.warn("Elemento nomeAdministrador não encontrado.");
        return;
    }

    elementos.nomeAdministrador.textContent =
        perfil.nome ||
        user.displayName ||
        user.email ||
        "Administrador";
}

/* =========================================
   CARREGAR ESTATÍSTICAS
========================================= */

async function carregarEstatisticas() {
    mostrarEstado("A carregar os dados do condomínio...");

    try {
        const [
            apartamentosSnapshot,
            utilizadoresSnapshot
        ] = await Promise.all([
            getDocs(collection(db, "apartamentos")),
            getDocs(collection(db, "utilizadores"))
        ]);

        let totalMoradores = 0;
        let totalAdministradores = 0;

        utilizadoresSnapshot.forEach((documento) => {
            const utilizador = documento.data();

            // Ignorar contas desactivadas
            if (
                utilizador.ativo === false ||
                utilizador.activo === false
            ) {
                return;
            }

            // Contar moradores
            if (utilizador.role === "resident") {
                totalMoradores++;
            }

            // Contar administradores e super administradores
            if (
                utilizador.role === "admin" ||
                utilizador.role === "super_admin"
            ) {
                totalAdministradores++;
            }
        });

        apresentarNumero(
            elementos.totalApartamentos,
            apartamentosSnapshot.size
        );

        apresentarNumero(
            elementos.totalMoradores,
            totalMoradores
        );

        apresentarNumero(
            elementos.totalAdministradores,
            totalAdministradores
        );

        console.log("Q18 - Estatísticas carregadas:", {
            apartamentos: apartamentosSnapshot.size,
            moradores: totalMoradores,
            administradores: totalAdministradores
        });

        mostrarEstado(
            "O painel administrativo está actualizado.",
            "success"
        );

    } catch (erro) {
        console.error("Erro ao carregar estatísticas:", erro);

        mostrarEstado(
            "Não foi possível carregar as estatísticas. Verifica as permissões do Firestore e a ligação à base de dados.",
            "error"
        );
    }
}

/* =========================================
   TERMINAR SESSÃO
========================================= */

async function terminarSessao() {
    const confirmar = confirm(
        "Tens a certeza de que pretendes terminar a sessão?"
    );

    if (!confirmar) return;

    try {
        if (elementos.logoutBtn) {
            elementos.logoutBtn.disabled = true;
        }

        await signOut(auth);

        window.location.replace(LOGIN_URL);

    } catch (erro) {
        console.error("Erro ao terminar sessão:", erro);

        mostrarEstado(
            "Não foi possível terminar a sessão. Tenta novamente.",
            "error"
        );

        if (elementos.logoutBtn) {
            elementos.logoutBtn.disabled = false;
        }
    }
}

/* =========================================
   EVENTOS
========================================= */

if (elementos.logoutBtn) {
    elementos.logoutBtn.addEventListener(
        "click",
        terminarSessao
    );
}

/* =========================================
   INICIALIZAÇÃO DO PAINEL
========================================= */

onAuthStateChanged(auth, async (user) => {
    if (inicializacaoEmCurso) return;

    if (!user) {
        window.location.replace(LOGIN_URL);
        return;
    }

    inicializacaoEmCurso = true;

    try {
        mostrarEstado("A verificar as permissões da conta...");

        const perfil = await validarAdministrador(user);

        // O utilizador será encaminhado para alterar a password
        if (!perfil) return;

        apresentarAdministrador(user, perfil);

        await carregarEstatisticas();

    } catch (erro) {
        console.error("Erro na inicialização do painel:", erro);

        mostrarEstado(
            erro.message || "Não foi possível validar a conta.",
            "error"
        );

        // Não terminar a sessão automaticamente.
        // Primeiro devemos identificar a origem do erro.

    } finally {
        inicializacaoEmCurso = false;
    }
});
