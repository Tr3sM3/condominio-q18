
/* =========================================
   CONDOMÍNIO Q18 KILAMBA
   SIDEBAR GLOBAL
========================================= */

(() => {
    "use strict";

    function inicializarSidebar() {
        const sidebar = document.querySelector(".sidebar");

        if (!sidebar) {
            console.warn("Sidebar: elemento .sidebar não encontrado.");
            return;
        }

        // Evita inicialização duplicada
        if (sidebar.dataset.inicializada === "true") return;
        sidebar.dataset.inicializada = "true";

        sidebar.id = "sidebar";

        // Overlay
        let overlay = document.querySelector(".sidebar-overlay");

        if (!overlay) {
            overlay = document.createElement("div");
            overlay.className = "sidebar-overlay";
            document.body.appendChild(overlay);
        }

        overlay.setAttribute("aria-hidden", "true");

        // Botão do menu
        let botaoMenu = document.querySelector("#menuToggle");

        if (!botaoMenu) {
            const localBotao = document.querySelector(
                ".topbar-left, .topbar-heading, .topbar"
            );

            if (localBotao) {
                botaoMenu = document.createElement("button");
                botaoMenu.type = "button";
                botaoMenu.id = "menuToggle";
                botaoMenu.className = "menu-toggle";
                botaoMenu.innerHTML = '<i class="fas fa-bars"></i>';
                localBotao.prepend(botaoMenu);
            }
        }

        if (!botaoMenu) {
            console.error(
                "Sidebar: não foi possível encontrar ou criar o botão."
            );
            return;
        }

        botaoMenu.classList.add("menu-toggle");
        botaoMenu.setAttribute("aria-controls", "sidebar");
        botaoMenu.setAttribute("aria-expanded", "false");
        botaoMenu.setAttribute("aria-label", "Abrir menu");

        // Ícone
        function actualizarBotao() {
            const aberto = sidebar.classList.contains("active");

            botaoMenu.setAttribute("aria-expanded", String(aberto));
            botaoMenu.setAttribute(
                "aria-label",
                aberto ? "Fechar menu" : "Abrir menu"
            );

            const icone = botaoMenu.querySelector("i");

            if (icone) {
                icone.className = aberto
                    ? "fas fa-times"
                    : "fas fa-bars";
            }
        }

        // Abrir menu
        function abrirMenu() {
            if (window.matchMedia("(max-width: 768px)").matches === false) {
                return;
            }

            sidebar.classList.add("active");
            document.body.classList.add("menu-aberto");
            overlay.setAttribute("aria-hidden", "false");

            actualizarBotao();
        }

        // Fechar menu
        function fecharMenu() {
            sidebar.classList.remove("active");
            document.body.classList.remove("menu-aberto");
            overlay.setAttribute("aria-hidden", "true");

            actualizarBotao();
        }

        // Alternar menu
        botaoMenu.addEventListener("click", event => {
            event.preventDefault();
            event.stopPropagation();

            if (sidebar.classList.contains("active")) {
                fecharMenu();
            } else {
                abrirMenu();
            }
        });

        // Fechar ao clicar no fundo
        overlay.addEventListener("click", fecharMenu);

        // Fechar ao seleccionar um link
        sidebar.querySelectorAll("a").forEach(link => {
            link.addEventListener("click", fecharMenu);
        });

        // Fechar com ESC
        document.addEventListener("keydown", event => {
            if (event.key === "Escape" &&
                sidebar.classList.contains("active")) {
                fecharMenu();
                botaoMenu.focus();
            }
        });

        // Ajustar ao mudar a dimensão do ecrã
        window.addEventListener("resize", () => {
            if (window.innerWidth > 768) {
                fecharMenu();
            }
        });

        actualizarBotao();

        console.log("Q18: menu principal inicializado.");
    }

    if (document.readyState === "loading") {
        document.addEventListener(
            "DOMContentLoaded",
            inicializarSidebar,
            { once: true }
        );
    } else {
        inicializarSidebar();
    }
})();
