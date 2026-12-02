
import {
    onAuthStateChanged,
    getIdTokenResult,
    signOut
} from "firebase/auth";

import {
    collection,
    getCountFromServer,
    query,
    where
} from "firebase/firestore";

import { auth, db } from "../firebase/config.js";

const totalApartamentos = document.getElementById("totalApartamentos");
const totalMoradores = document.getElementById("totalMoradores");
const totalAdministradores = document.getElementById("totalAdministradores");
const estadoPainel = document.getElementById("estadoPainel");
const nomeAdministrador = document.getElementById("nomeAdministrador");
const logoutBtn = document.getElementById("logoutBtn");

async function carregarEstatisticas() {
    try {
        const apartamentosQuery = collection(db, "apartamentos");

        const moradoresQuery = query(
            collection(db, "utilizadores"),
            where("role", "==", "resident")
        );

        const administradoresQuery = query(
            collection(db, "utilizadores"),
            where("role", "in", ["admin", "super_admin"])
        );

        const [apartamentos, moradores, administradores] =
            await Promise.all([
                getCountFromServer(apartamentosQuery),
                getCountFromServer(moradoresQuery),
                getCountFromServer(administradoresQuery)
            ]);

        totalApartamentos.textContent =
            apartamentos.data().count;

        totalMoradores.textContent =
            moradores.data().count;

        totalAdministradores.textContent =
            administradores.data().count;

        estadoPainel.textContent = "Dados actualizados";

    } catch (error) {
        console.error("Erro ao carregar estatísticas:", error);

        estadoPainel.textContent =
            "Não foi possível carregar os dados. Verifica as regras do Firestore.";
    }
}

onAuthStateChanged(auth, async (user) => {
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

        nomeAdministrador.textContent =
            user.displayName || user.email;

        await carregarEstatisticas();

    } catch (error) {
        console.error("Erro ao verificar permissões:", error);
        await signOut(auth);
        window.location.replace("/");
    }
});

logoutBtn.addEventListener("click", async () => {
    await signOut(auth);
    window.location.replace("/");
});
