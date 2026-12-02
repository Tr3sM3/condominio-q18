
import {
    signInWithEmailAndPassword,
    signOut,
    getIdTokenResult
} from "firebase/auth";

import {
    doc,
    getDoc
} from "firebase/firestore";

import { auth, db } from "./config.js";

function gerarEmail(apartamento) {
    const numero = apartamento.trim().toLowerCase()
        .replace(/[^a-z0-9._-]/g, "");

    if (!numero) {
        throw new Error("Identificador inválido.");
    }

    return `apto-${numero}@condoq18.local`;
}

export async function login(identificador, password) {
    const valor = identificador.trim();

    const email = valor.includes("@")
        ? valor.toLowerCase()
        : gerarEmail(valor);

    const resultado = await signInWithEmailAndPassword(
        auth,
        email,
        password
    );

    try {
        const utilizador = resultado.user;

        // Actualizar e consultar as Custom Claims.
        const token = await getIdTokenResult(utilizador, true);

        // Consultar o perfil no Firestore.
        const perfilRef = doc(db, "utilizadores", utilizador.uid);
        const perfilSnapshot = await getDoc(perfilRef);

        if (!perfilSnapshot.exists()) {
            throw new Error(
                "O perfil deste utilizador não foi encontrado."
            );
        }

        const perfil = perfilSnapshot.data();

        // Obter o perfil de acesso.
        const role = token.claims.role || perfil.role;

        // Verificar alteração obrigatória nas duas fontes.
        const mustChangePassword =
            token.claims.mustChangePassword === true ||
            perfil.deveAlterarPassword === true;

        console.log("Diagnóstico do login:", {
            email: utilizador.email,
            uid: utilizador.uid,
            role,
            claimPassword: token.claims.mustChangePassword,
            firestorePassword: perfil.deveAlterarPassword,
            mustChangePassword
        });

        if (!["super_admin", "admin", "resident"].includes(role)) {
            throw new Error(
                "Esta conta não possui permissões de acesso."
            );
        }

        return {
            user: utilizador,
            role,
            mustChangePassword
        };

    } catch (error) {
        await signOut(auth);
        throw error;
    }
}

export function logout() {
    return signOut(auth);
}
