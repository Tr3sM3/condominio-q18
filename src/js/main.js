
import { login } from "../firebase/auth.js";

const loginForm = document.getElementById("loginForm");

if (loginForm) {
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const identificador = document
            .getElementById("apartamento").value.trim();

        const password = document
            .getElementById("password").value;

        const loginBtn = document.getElementById("loginBtn");
        const btnText = document.getElementById("btnText");
        const loginError = document.getElementById("loginError");

        loginError.textContent = "";
        loginBtn.disabled = true;
        btnText.textContent = "A verificar...";

        try {
            const resultado = await login(identificador, password);

            if (
                resultado.mustChangePassword &&
                ["resident", "admin", "super_admin"].includes(resultado.role)
            ) {
                window.location.replace(
                    "/src/pages/alterar-password.html"
                );
                return;
            }

            if (
                resultado.role === "super_admin" ||
                resultado.role === "admin"
            ) {
                window.location.replace("/src/pages/admin.html");
                return;
            }

            if (resultado.role === "resident") {
                window.location.replace(
                    "/src/pages/painel-moradores.html"
                );
                return;
            }

            throw new Error("Perfil de utilizador não reconhecido.");

        } catch (error) {
            console.error("Erro de autenticação:", error);

            if (
                error.code === "auth/invalid-credential" ||
                error.code === "auth/user-not-found" ||
                error.code === "auth/wrong-password"
            ) {
                loginError.textContent =
                    "Utilizador ou palavra-passe incorrectos.";

            } else if (error.code === "auth/too-many-requests") {
                loginError.textContent =
                    "Demasiadas tentativas. Tenta novamente mais tarde.";

            } else {
                loginError.textContent =
                    error.message || "Não foi possível entrar.";
            }

        } finally {
            loginBtn.disabled = false;
            btnText.textContent = "Entrar na plataforma";
        }
    });
}

