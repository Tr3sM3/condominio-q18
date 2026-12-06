
import {
    onAuthStateChanged,
    getIdTokenResult,
    signOut
} from "firebase/auth";

import {
    collection,
    getDocs,
    doc,
    getDoc
} from "firebase/firestore";

import { auth, db } from "../firebase/config.js";

/* =========================================
   ELEMENTOS DA PÁGINA
========================================= */

const lista = document.getElementById("listaApartamentos");
const mensagem = document.getElementById("mensagemApartamentos");
const pesquisa = document.getElementById("pesquisaApartamento");
const nomeAdministrador = document.getElementById("nomeAdministrador");
const logoutBtn = document.getElementById("logoutBtn");

const totalApartamentos = document.getElementById("totalApartamentos");
const apartamentosDisponiveis = document.getElementById("apartamentosDisponiveis");
const apartamentosOcupados = document.getElementById("apartamentosOcupados");
const apartamentosSemMorador = document.getElementById("apartamentosSemMorador");

let apartamentos = [];
let carregamentoEmCurso = false;
let inicializacaoEmCurso = false;

/* =========================================
   FUNÇÕES AUXILIARES
========================================= */

function actualizarTexto(elemento, valor) {
    if (elemento) {
        elemento.textContent = valor;
    }
}

function mostrarMensagem(texto, tipo = "info") {
    if (!mensagem) return;

    mensagem.textContent = texto;
    mensagem.dataset.tipo = tipo;
}

function normalizarNumero(numero) {
    return String(numero || "").trim().toUpperCase();
}

function obterNumeroOrdenacao(numero) {
    const correspondencia = normalizarNumero(numero).match(/^Q18A(\d+)$/);

    return correspondencia
        ? Number(correspondencia[1])
        : Number.MAX_SAFE_INTEGER;
}

/* =========================================
   ORDENAÇÃO
========================================= */

function ordenarApartamentos(a, b) {
    return obterNumeroOrdenacao(a.numero) -
        obterNumeroOrdenacao(b.numero);
}

/* =========================================
   RENDERIZAÇÃO DA LISTA
========================================= */

function mostrarApartamentos(filtro = "") {
    if (!lista) return;

    const termo = normalizarNumero(filtro);

    const filtrados = apartamentos.filter(apartamento =>
        normalizarNumero(apartamento.numero).includes(termo)
    );

    lista.replaceChildren();

    if (filtrados.length === 0) {
        const linha = document.createElement("tr");
        const celula = document.createElement("td");

        celula.colSpan = 3;
        celula.className = "table-message";
        celula.textContent = "Nenhum apartamento encontrado.";

        linha.appendChild(celula);
        lista.appendChild(linha);

        mostrarMensagem("Nenhum apartamento encontrado.");
        return;
    }

    mostrarMensagem(
        `${filtrados.length} apartamento(s) encontrado(s).`
    );

    const fragmento = document.createDocumentFragment();

    filtrados.forEach(apartamento => {
        const temMorador = Boolean(apartamento.moradorUid);

        const linha = document.createElement("tr");

        const numero = document.createElement("td");
        numero.textContent =
            apartamento.numero || "Não identificado";

        const estado = document.createElement("td");
        const estadoBadge = document.createElement("span");

        estadoBadge.className = "apartment-status";

        const estadoOriginal = String(
            apartamento.estado || ""
        ).trim().toLowerCase();

        const estadosConhecidos = {
            disponivel: "Disponível",
            ocupado: "Ocupado",
            indisponivel: "Indisponível"
        };

        estadoBadge.textContent =
            estadosConhecidos[estadoOriginal] ||
            apartamento.estado ||
            "Não definido";

        estadoBadge.dataset.estado = estadoOriginal;

        estado.appendChild(estadoBadge);

        const morador = document.createElement("td");

        morador.textContent = temMorador
            ? "Conta associada"
            : "Sem morador associado";

        linha.append(numero, estado, morador);

        fragmento.appendChild(linha);
    });

    lista.appendChild(fragmento);
}

/* =========================================
   ACTUALIZAR ESTATÍSTICAS
========================================= */

function actualizarEstatisticas() {
    const total = apartamentos.length;

    const ocupados = apartamentos.filter(
        item => Boolean(item.moradorUid)
    ).length;

    const disponiveis = apartamentos.filter(
        item =>
            String(item.estado || "").trim().toLowerCase() === "disponivel"
    ).length;

    const semMorador = total - ocupados;

    actualizarTexto(totalApartamentos, total);
    actualizarTexto(apartamentosDisponiveis, disponiveis);
    actualizarTexto(apartamentosOcupados, ocupados);
    actualizarTexto(apartamentosSemMorador, semMorador);
}

/* =========================================
   CARREGAR APARTAMENTOS
========================================= */

async function carregarApartamentos() {
    if (carregamentoEmCurso) return;

    carregamentoEmCurso = true;

    mostrarMensagem("A carregar apartamentos...");

    try {
        const resultado = await getDocs(
            collection(db, "apartamentos")
        );

        apartamentos = resultado.docs.map(documento => {
            const dados = documento.data();

            return {
                id: documento.id,
                ...dados,
                numero: dados.numero || documento.id
            };
        });

        apartamentos.sort(ordenarApartamentos);

        actualizarEstatisticas();

        mostrarApartamentos(pesquisa?.value || "");

    } catch (error) {
        console.error("Erro ao carregar apartamentos:", error);

        mostrarMensagem(
            "Não foi possível consultar os apartamentos. Verifica a ligação e as regras do Firestore.",
            "error"
        );

    } finally {
        carregamentoEmCurso = false;
    }
}

/* =========================================
   VALIDAR ADMINISTRADOR
========================================= */

async function validarAdministrador(user) {
    const token = await getIdTokenResult(user, true);

    const referencia = doc(db, "utilizadores", user.uid);
    const resultado = await getDoc(referencia);

    if (!resultado.exists()) {
        throw new Error(
            "O perfil do administrador não foi encontrado."
        );
    }

    const perfil = resultado.data();

    const role =
        token.claims.role ||
        perfil.role;

    if (!["super_admin", "admin"].includes(role)) {
        throw new Error(
            "Não tens permissão para consultar esta página."
        );
    }

    if (perfil.ativo === false || perfil.activo === false) {
        throw new Error(
            "A tua conta encontra-se desactivada."
        );
    }

    const deveAlterarPassword =
        token.claims.mustChangePassword === true ||
        perfil.deveAlterarPassword === true;

    if (deveAlterarPassword) {
        window.location.replace(
            "/src/pages/alterar-password.html"
        );

        return null;
    }

    return perfil;
}

/* =========================================
   PESQUISA
========================================= */

pesquisa?.addEventListener("input", () => {
    mostrarApartamentos(pesquisa.value);
});

/* =========================================
   TERMINAR SESSÃO
========================================= */

logoutBtn?.addEventListener("click", async () => {
    if (!confirm("Tens a certeza de que pretendes terminar a sessão?")) {
        return;
    }

    try {
        logoutBtn.disabled = true;

        await signOut(auth);

        window.location.replace("/");

    } catch (error) {
        console.error("Erro ao terminar sessão:", error);

        mostrarMensagem(
            "Não foi possível terminar a sessão. Tenta novamente.",
            "error"
        );

        logoutBtn.disabled = false;
    }
});

/* =========================================
   AUTENTICAÇÃO E INICIALIZAÇÃO
========================================= */

onAuthStateChanged(auth, async user => {
    if (inicializacaoEmCurso) return;

    if (!user) {
        window.location.replace("/");
        return;
    }

    inicializacaoEmCurso = true;

    try {
        mostrarMensagem(
            "A verificar as permissões da conta..."
        );

        const perfil = await validarAdministrador(user);

        if (!perfil) return;

        actualizarTexto(
            nomeAdministrador,
            perfil.nome ||
            user.displayName ||
            user.email ||
            "Administrador"
        );

        await carregarApartamentos();

    } catch (error) {
        console.error(
            "Erro na página de apartamentos:",
            error
        );

        mostrarMensagem(
            error.message || "Não foi possível validar a conta.",
            "error"
        );

        // Não terminar automaticamente a sessão.
        // Erros de consulta não devem expulsar o administrador.

    } finally {
        inicializacaoEmCurso = false;
    }
});
