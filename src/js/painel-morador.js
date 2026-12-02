
import { onAuthStateChanged, signOut, getIdTokenResult } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";

import { auth, db } from "../firebase/config.js";

const elemento = (id) => document.getElementById(id);

const mensagemErro = elemento("mensagemErro");

function mostrarErro(mensagem) {
    mensagemErro.textContent = mensagem;
    mensagemErro.style.display = "block";
}

function mostrarEstado(ativo) {
    const texto = ativo ? "Activa" : "Desactivada";

    elemento("estadoConta").textContent = texto;
    elemento("dadosEstado").textContent = texto;

    elemento("estadoConta").className =
        ativo ? "status-active" : "status-inactive";

    elemento("dadosEstado").className =
        ativo ? "status-active" : "status-inactive";
}

async function carregarPainel(user) {
    const token = await getIdTokenResult(user, true);

    if (token.claims.role !== "resident") {
        window.location.href = "/src/pages/admin.html";
        return;
    }

    if (token.claims.mustChangePassword === true) {
        window.location.href = "/src/pages/alterar-password.html";
        return;
    }

    const referencia = doc(db, "utilizadores", user.uid);
    const resultado = await getDoc(referencia);

    if (!resultado.exists()) {
        throw new Error("Não foi encontrado o perfil deste morador.");
    }

    const perfil = resultado.data();

    if (perfil.ativo !== true) {
        await signOut(auth);
        window.location.href = "/";
        return;
    }

    const nome = perfil.nome || "Morador";
    const apartamento = perfil.apartamento || "Não atribuído";

    elemento("nomeMorador").textContent = nome;
    elemento("nomeTopo").textContent = nome;
    elemento("apartamentoTopo").textContent = apartamento;

    elemento("numeroApartamento").textContent = apartamento;
    elemento("dadosNome").textContent = nome;
    elemento("dadosApartamento").textContent = apartamento;

    mostrarEstado(perfil.ativo);
}

onAuthStateChanged(auth, async (user) => {
    if (!user) {
        window.location.href = "/";
        return;
    }

    try {
        await carregarPainel(user);
    } catch (error) {
        console.error("Erro ao carregar painel do morador:", error);
        mostrarErro(
            error.message || "Não foi possível carregar os teus dados."
        );
    }
});

elemento("logoutBtn").addEventListener("click", async () => {
    try {
        await signOut(auth);
        window.location.href = "/";
    } catch (error) {
        console.error("Erro ao terminar sessão:", error);
        mostrarErro("Não foi possível terminar a sessão.");
    }
});

elemento("anoActual").textContent = new Date().getFullYear();

elemento("menuToggle").addEventListener("click", () => {
    elemento("sidebar").classList.toggle("open");
});
