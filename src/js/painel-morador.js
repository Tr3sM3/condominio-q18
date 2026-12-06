import { API_BASE as API_URL } from "./api-config.js";
import "./agregado-morador.js";

import { auth } from "../firebase/config.js";

import {
    onAuthStateChanged,
    signOut
} from "firebase/auth";

/* =====================================================
   CONFIGURAÇÃO
===================================================== */


const $ = (id) => document.getElementById(id);

let utilizador = null;

/* =====================================================
   AVISOS
===================================================== */

function mostrarErro(mensagem) {
    const aviso = $("mensagemErro");

    if (!aviso) return;

    aviso.textContent = mensagem;
    aviso.style.display = "block";
}

function esconderErro() {
    const aviso = $("mensagemErro");

    if (!aviso) return;

    aviso.textContent = "";
    aviso.style.display = "none";
}

/* =====================================================
   COMUNICAÇÃO COM O BACKEND
===================================================== */

async function api(caminho) {
    if (!auth.currentUser) {
        throw new Error("A sessão terminou. Inicia sessão novamente.");
    }

    const token = await auth.currentUser.getIdToken(true);

    let resposta;

    try {
        resposta = await fetch(`${API_URL}${caminho}`, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json"
            }
        });
    } catch (erro) {
        console.error("Erro de ligação:", erro);

        throw new Error(
            "Não foi possível contactar o servidor. Verifica a tua ligação à Internet."
        );
    }

    const texto = await resposta.text();

    let dados;

    try {
        dados = texto ? JSON.parse(texto) : {};
    } catch {
        throw new Error("O servidor devolveu uma resposta inválida.");
    }

    if (!resposta.ok || dados.sucesso === false) {
        throw new Error(
            dados.mensagem ||
            dados.erro ||
            `Erro ${resposta.status} ao consultar os dados.`
        );
    }

    return dados;
}

/* =====================================================
   ESTADO DA CONTA
===================================================== */

function mostrarEstado(ativo) {
    const texto = ativo ? "Activa" : "Desactivada";

    $("estadoConta").textContent = texto;
    $("dadosEstado").textContent = texto;

    $("estadoConta").className =
        ativo ? "status-active" : "status-inactive";

    $("dadosEstado").className =
        ativo ? "status-active" : "status-inactive";
}

/* =====================================================
   DADOS DO MORADOR
===================================================== */

function apresentarPerfil(perfil) {
    const nome = perfil.nome || "Morador";
    const apartamento = perfil.apartamento || "Não atribuído";

    $("nomeMorador").textContent = nome;
    $("nomeTopo").textContent = nome;
    $("apartamentoTopo").textContent = apartamento;

    $("numeroApartamento").textContent = apartamento;
    $("dadosNome").textContent = nome;
    $("dadosApartamento").textContent = apartamento;

    mostrarEstado(perfil.ativo === true);
}

/* =====================================================
   COMUNICADOS - CONSULTA DO MORADOR
===================================================== */

function formatarDataPublicacao(valor) {
    if (!valor) return "Data não disponível";

    let data = null;

    if (typeof valor === "number") {
        data = new Date(valor);
    } else if (typeof valor === "string") {
        data = new Date(valor);
    } else if (typeof valor === "object") {
        if (typeof valor.seconds === "number") {
            data = new Date(valor.seconds * 1000);
        } else if (typeof valor._seconds === "number") {
            data = new Date(valor._seconds * 1000);
        }
    }

    if (!data || Number.isNaN(data.getTime())) {
        return "Data não disponível";
    }

    return new Intl.DateTimeFormat("pt-PT", {
        day: "2-digit",
        month: "long",
        year: "numeric"
    }).format(data);
}

function criarElemento(tag, classe, conteudo) {
    const elemento = document.createElement(tag);

    if (classe) elemento.className = classe;

    if (conteudo !== undefined && conteudo !== null) {
        elemento.textContent = String(conteudo);
    }

    return elemento;
}

function mostrarEstadoVazio(lista, icone, titulo, descricao) {
    lista.replaceChildren();

    const estado = criarElemento("div", "empty-state");

    estado.appendChild(
        criarElemento("i", icone)
    );

    estado.appendChild(
        criarElemento("strong", "", titulo)
    );

    estado.appendChild(
        criarElemento("p", "", descricao)
    );

    lista.appendChild(estado);
}

function criarEtiqueta(texto, classe) {
    return criarElemento("span", `publicacao-etiqueta ${classe}`, texto);
}

async function carregarComunicados() {
    const lista = $("listaComunicados");

    if (!lista) return;

    try {
        const resposta = await api("/comunicados");
        const comunicados = Array.isArray(resposta.comunicados)
            ? resposta.comunicados
            : [];

        if (comunicados.length === 0) {
            mostrarEstadoVazio(
                lista,
                "fa-regular fa-bell",
                "Sem comunicados disponíveis",
                "Quando a administração publicar avisos, eles aparecerão nesta área."
            );
            return;
        }

        lista.replaceChildren();

        comunicados.forEach(comunicado => {
            const cartao = criarElemento("article", "publicacao-card");

            const topo = criarElemento("div", "publicacao-topo");

            topo.appendChild(
                criarEtiqueta(
                    comunicado.prioridade === "urgente"
                        ? "Urgente"
                        : comunicado.prioridade === "alta"
                            ? "Alta prioridade"
                            : "Normal",
                    `prioridade-${comunicado.prioridade || "normal"}`
                )
            );

            topo.appendChild(
                criarElemento(
                    "span",
                    "publicacao-data",
                    formatarDataPublicacao(
                        comunicado.publicadoEm || comunicado.criadoEm
                    )
                )
            );

            cartao.appendChild(topo);

            cartao.appendChild(
                criarElemento(
                    "h4",
                    "publicacao-titulo",
                    comunicado.titulo || "Comunicado"
                )
            );

            cartao.appendChild(
                criarElemento(
                    "p",
                    "publicacao-descricao",
                    comunicado.mensagem || ""
                )
            );

            lista.appendChild(cartao);
        });

    } catch (erro) {
        console.error("Erro ao carregar comunicados:", erro);

        mostrarEstadoVazio(
            lista,
            "fa-solid fa-triangle-exclamation",
            "Não foi possível carregar os comunicados",
            erro.message || "Tenta novamente mais tarde."
        );
    }
}

/* =====================================================
   OCORRÊNCIAS - CONSULTA DO MORADOR
===================================================== */

function carregarEtiquetaEstadoOcorrencia(estado) {
    const estados = {
        aberta: {
            texto: "Aberta",
            classe: "estado-aberta"
        },
        em_tratamento: {
            texto: "Em tratamento",
            classe: "estado-tratamento"
        },
        resolvida: {
            texto: "Resolvida",
            classe: "estado-resolvida"
        }
    };

    return estados[estado] || {
        texto: "Em actualização",
        classe: "estado-aberta"
    };
}

async function carregarOcorrencias() {
    const lista = $("listaOcorrencias");

    if (!lista) return;

    try {
        const resposta = await api("/ocorrencias");
        const ocorrencias = Array.isArray(resposta.ocorrencias)
            ? resposta.ocorrencias
            : [];

        if (ocorrencias.length === 0) {
            mostrarEstadoVazio(
                lista,
                "fa-solid fa-clipboard-check",
                "Sem ocorrências disponíveis",
                "Não existem ocorrências gerais ou destinadas ao teu apartamento."
            );
            return;
        }

        lista.replaceChildren();

        ocorrencias.forEach(ocorrencia => {
            const cartao = criarElemento("article", "publicacao-card");

            const topo = criarElemento("div", "publicacao-topo");

            const estado = carregarEtiquetaEstadoOcorrencia(
                ocorrencia.estado
            );

            topo.appendChild(
                criarEtiqueta(estado.texto, estado.classe)
            );

            topo.appendChild(
                criarElemento(
                    "span",
                    "publicacao-data",
                    formatarDataPublicacao(ocorrencia.criadoEm)
                )
            );

            cartao.appendChild(topo);

            cartao.appendChild(
                criarElemento(
                    "h4",
                    "publicacao-titulo",
                    ocorrencia.titulo || "Ocorrência"
                )
            );

            cartao.appendChild(
                criarElemento(
                    "p",
                    "publicacao-descricao",
                    ocorrencia.descricao || ""
                )
            );

            const destino = ocorrencia.destino === "apartamento"
                ? `Destinada ao apartamento ${ocorrencia.apartamento || ""}`
                : "Ocorrência geral";

            cartao.appendChild(
                criarElemento("small", "publicacao-destino", destino)
            );

            lista.appendChild(cartao);
        });

    } catch (erro) {
        console.error("Erro ao carregar ocorrências:", erro);

        mostrarEstadoVazio(
            lista,
            "fa-solid fa-triangle-exclamation",
            "Não foi possível carregar as ocorrências",
            erro.message || "Tenta novamente mais tarde."
        );
    }
}


/* =====================================================
   MULTAS - CONSULTA DO MORADOR (APENAS LEITURA)
===================================================== */

function etiquetaEstadoMulta(estado) {
    const estados = {
        pendente: {
            texto: "Pendente",
            classe: "estado-tratamento"
        },
        paga: {
            texto: "Paga",
            classe: "estado-resolvida"
        },
        anulada: {
            texto: "Anulada",
            classe: "estado-aberta"
        }
    };

    return estados[estado] || {
        texto: "Estado não disponível",
        classe: "estado-aberta"
    };
}

function formatarValorMulta(valor) {
    const numero = Number(valor);

    if (!Number.isSafeInteger(numero) || numero < 0) {
        return "Valor não disponível";
    }

    return `${new Intl.NumberFormat("pt-AO").format(numero)} Kz`;
}

async function carregarMultasMorador() {
    const lista = $("listaMultasMorador");

    if (!lista) return;

    try {
        const resposta = await api("/multas");
        const multas = Array.isArray(resposta.multas)
            ? resposta.multas
            : [];

        if (multas.length === 0) {
            mostrarEstadoVazio(
                lista,
                "fa-solid fa-circle-check",
                "Não existem multas registadas",
                "Actualmente, não existem multas associadas ao teu apartamento."
            );
            return;
        }

        lista.replaceChildren();

        multas.forEach(multa => {
            const cartao = criarElemento("article", "publicacao-card");
            const topo = criarElemento("div", "publicacao-topo");
            const estado = etiquetaEstadoMulta(multa.estado);

            topo.appendChild(
                criarEtiqueta(estado.texto, estado.classe)
            );

            topo.appendChild(
                criarElemento(
                    "span",
                    "publicacao-data",
                    formatarDataPublicacao(multa.dataMulta)
                )
            );

            cartao.appendChild(topo);

            cartao.appendChild(
                criarElemento(
                    "h4",
                    "publicacao-titulo",
                    multa.motivo || "Multa"
                )
            );

            cartao.appendChild(
                criarElemento(
                    "p",
                    "publicacao-descricao",
                    multa.descricao || "Sem descrição disponível."
                )
            );

            const valor = criarElemento(
                "strong",
                "multa-valor-morador",
                `Valor: ${formatarValorMulta(multa.valor)}`
            );

            cartao.appendChild(valor);

            lista.appendChild(cartao);
        });

    } catch (erro) {
        console.error("Erro ao carregar multas do morador:", erro);

        mostrarEstadoVazio(
            lista,
            "fa-solid fa-triangle-exclamation",
            "Não foi possível carregar as multas",
            erro.message || "Tenta novamente mais tarde."
        );
    }
}
async function carregarInformacoesCondominio() {
    await Promise.allSettled([
        carregarComunicados(),
        carregarOcorrencias(),
        carregarMultasMorador()
    ]);
}

/* =====================================================
   CARREGAR PAINEL
===================================================== */

async function carregarPainel(user) {
    const token = await user.getIdTokenResult(true);

    if (token.claims.role !== "resident") {
        window.location.href = "/src/pages/admin.html";
        return;
    }

    const estado = await api("/estado");

    const perfil =
        estado.utilizador ||
        estado.perfil ||
        {};

    if (!perfil || !perfil.apartamento) {
        throw new Error(
            "Não foi possível localizar o perfil ou o apartamento deste morador."
        );
    }

    // Verificar a obrigação de alterar a palavra-passe.
    const deveAlterar =
        token.claims.mustChangePassword === true ||
        perfil.deveAlterarPassword === true;

    if (deveAlterar) {
        window.location.href =
            "/src/pages/alterar-password.html";
        return;
    }

    if (perfil.ativo !== true) {
        await signOut(auth);
        window.location.href = "/";

        return;
    }

    apresentarPerfil(perfil);

    // Consultar comunicados e ocorrências em modo de leitura.
    void carregarInformacoesCondominio();
}

/* =====================================================
   MENU MOBILE
===================================================== */

function configurarMenu() {
    const sidebar = $("sidebar");
    const menuToggle = $("menuToggle");

    if (!sidebar || !menuToggle) return;

    // Criar overlay automaticamente.
    let overlay = $("sidebarOverlay");

    if (!overlay) {
        overlay = document.createElement("div");

        overlay.id = "sidebarOverlay";
        overlay.className = "sidebar-overlay";

        document.body.appendChild(overlay);
    }

    function abrirMenu() {
        sidebar.classList.add("open");
        overlay.classList.add("visible");

        menuToggle.setAttribute("aria-expanded", "true");
    }

    function fecharMenu() {
        sidebar.classList.remove("open");
        overlay.classList.remove("visible");

        menuToggle.setAttribute("aria-expanded", "false");
    }

    menuToggle.addEventListener("click", () => {
        if (sidebar.classList.contains("open")) {
            fecharMenu();
        } else {
            abrirMenu();
        }
    });

    overlay.addEventListener("click", fecharMenu);

    sidebar.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", fecharMenu);
    });

    document.addEventListener("keydown", evento => {
        if (evento.key === "Escape") {
            fecharMenu();
        }
    });
}

/* =====================================================
   TERMINAR SESSÃO
===================================================== */

async function terminarSessao() {
    const botao = $("logoutBtn");

    if (botao) botao.disabled = true;

    try {
        await signOut(auth);

        window.location.href = "/";

    } catch (erro) {
        console.error("Erro ao terminar sessão:", erro);

        mostrarErro(
            "Não foi possível terminar a sessão. Tenta novamente."
        );

        if (botao) botao.disabled = false;
    }
}

/* =====================================================
   INICIALIZAÇÃO
===================================================== */

function inicializar() {
    $("anoActual").textContent = new Date().getFullYear();

    configurarMenu();

    $("logoutBtn")?.addEventListener(
        "click",
        terminarSessao
    );

    onAuthStateChanged(auth, async user => {
        esconderErro();

        if (!user) {
            window.location.href = "/";
            return;
        }

        utilizador = user;

        try {
            await carregarPainel(utilizador);
        } catch (erro) {
            console.error(
                "Erro ao carregar painel do morador:",
                erro
            );

            mostrarErro(
                erro.message ||
                "Não foi possível carregar os teus dados."
            );
        }
    });
}

inicializar();

