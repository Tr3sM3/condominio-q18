
import {
    onAuthStateChanged,
    getIdTokenResult,
    signOut
} from "firebase/auth";

import {
    collection,
    getDocs
} from "firebase/firestore";

import { auth, db } from "../firebase/config.js";

const lista = document.getElementById("listaApartamentos");
const mensagem = document.getElementById("mensagemApartamentos");
const pesquisa = document.getElementById("pesquisaApartamento");

let apartamentos = [];

function ordenarApartamentos(a, b) {
    const numeroA = Number(a.numero.replace("Q18A", ""));
    const numeroB = Number(b.numero.replace("Q18A", ""));
    return numeroA - numeroB;
}

function mostrarApartamentos(filtro = "") {
    const termo = filtro.trim().toUpperCase();

    const filtrados = apartamentos.filter(apartamento =>
        apartamento.numero.toUpperCase().includes(termo)
    );

    lista.innerHTML = "";

    if (filtrados.length === 0) {
        mensagem.textContent = "Nenhum apartamento encontrado.";
        return;
    }

    mensagem.textContent = `${filtrados.length} apartamento(s) encontrado(s).`;

    filtrados.forEach(apartamento => {
        const temMorador = Boolean(apartamento.moradorUid);

        const linha = document.createElement("tr");

        const numero = document.createElement("td");
        numero.textContent = apartamento.numero;

        const estado = document.createElement("td");
        const estadoBadge = document.createElement("span");
        estadoBadge.className = "apartment-status";
        estadoBadge.textContent = apartamento.estado || "Não definido";
        estado.appendChild(estadoBadge);

        const morador = document.createElement("td");
        morador.textContent = temMorador
            ? "Conta associada"
            : "Sem morador associado";

        linha.append(numero, estado, morador);
        lista.appendChild(linha);
    });
}

async function carregarApartamentos() {
    try {
        const resultado = await getDocs(
            collection(db, "apartamentos")
        );

        apartamentos = resultado.docs.map(documento => ({
            id: documento.id,
            ...documento.data()
        }));

        apartamentos.sort(ordenarApartamentos);

        const total = apartamentos.length;
        const ocupados = apartamentos.filter(
            item => Boolean(item.moradorUid)
        ).length;

        const disponiveis = apartamentos.filter(
            item => item.estado === "disponivel"
        ).length;

        document.getElementById("totalApartamentos").textContent = total;
        document.getElementById("apartamentosDisponiveis").textContent =
            disponiveis;
        document.getElementById("apartamentosOcupados").textContent =
            ocupados;
        document.getElementById("apartamentosSemMorador").textContent =
            total - ocupados;

        mostrarApartamentos();

    } catch (error) {
        console.error("Erro ao carregar apartamentos:", error);
        mensagem.textContent =
            "Não foi possível consultar os apartamentos. Verifica as regras do Firestore.";
    }
}

pesquisa.addEventListener("input", () => {
    mostrarApartamentos(pesquisa.value);
});

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.replace("/");
        return;
    }

    try {
        const token = await getIdTokenResult(user, true);
        const role = token.claims.role;

        if (!["super_admin", "admin"].includes(role)) {
            await signOut(auth);
            window.location.replace("/");
            return;
        }

        document.getElementById("nomeAdministrador").textContent =
            user.displayName || user.email;

        await carregarApartamentos();

    } catch (error) {
        console.error("Erro de autenticação:", error);
        await signOut(auth);
        window.location.replace("/");
    }
});

document.getElementById("logoutBtn").addEventListener("click", async () => {
    await signOut(auth);
    window.location.replace("/");
});
