import { API_BASE as API_URL } from "./api-config.js";

import { auth } from "../firebase/config.js";
import { onAuthStateChanged, signOut } from "firebase/auth";

const $ = (id) => document.getElementById(id);

let pagamentos = [];
let pagamentoParaRejeitar = null;

function kz(valor) {
  return new Intl.NumberFormat("pt-AO", {
    style: "currency",
    currency: "AOA",
    maximumFractionDigits: 0
  }).format(Number(valor || 0));
}

function dataPt(valor) {
  if (!valor) return "—";

  let d;

  if (valor?.seconds) {
    d = new Date(valor.seconds * 1000);
  } else if (valor?._seconds) {
    d = new Date(valor._seconds * 1000);
  } else {
    d = new Date(valor);
  }

  return Number.isNaN(d.getTime())
    ? String(valor)
    : d.toLocaleString("pt-AO");
}

function escapar(v) {
  return String(v ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function estadoLabel(estado) {
  return ({
    em_validacao: "Em validação",
    aprovado: "Aprovado",
    rejeitado: "Rejeitado"
  })[estado] || estado || "Desconhecido";
}

function tipoLabel(p) {
  if (p.tipo === "anual") {
    return `Anual · ${p.ano || (p.periodos || []).join(", ")}`;
  }

  if (p.tipo === "parcial") {
    return `Parcial · ${p.periodo || ""}`;
  }

  return `Mensal · ${p.periodo || ""}`;
}

function aviso(mensagem, sucesso = false) {
  const el = $("avisoEstado");

  if (!el) return;

  el.textContent = mensagem;
  el.className = `vp-notice${sucesso ? " success" : ""}`;
  el.hidden = false;
}

function esconderAviso() {
  const el = $("avisoEstado");

  if (el) {
    el.hidden = true;
    el.textContent = "";
  }
}

/* =====================================================
   COMUNICAÇÃO COM A API
===================================================== */

async function pedido(caminho, opcoes = {}) {
  const user = auth.currentUser;

  if (!user) {
    throw new Error("A sessão terminou. Inicia sessão novamente.");
  }

  const token = await user.getIdToken(true);

  const url = `${API_URL}${caminho}`;

  let resposta;

  try {
    resposta = await fetch(url, {
      ...opcoes,

      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        ...(opcoes.headers || {})
      }
    });

  } catch (erro) {
    console.error("Erro de ligação à API:", erro);

    throw new Error(
      "Não foi possível contactar o servidor. Verifica a ligação à Internet ou a configuração CORS."
    );
  }

  const texto = await resposta.text();

  let dados = {};

  try {
    dados = texto ? JSON.parse(texto) : {};
  } catch {
    console.error("Resposta inválida da API:", texto);

    throw new Error(
      "O servidor devolveu uma resposta inválida."
    );
  }

  console.log("API:", url);
  console.log("HTTP:", resposta.status);
  console.log("Resposta:", dados);

  if (!resposta.ok || dados.sucesso === false) {
    throw new Error(
      dados.erro ||
      dados.mensagem ||
      dados.message ||
      `Erro ${resposta.status} ao comunicar com o servidor.`
    );
  }

  return dados;
}

/* =====================================================
   PROCESSAR RESPOSTAS
===================================================== */

async function verComprovativo(id, btn) {
  const janela = window.open("about:blank", "_blank");

  if (!janela) {
    aviso("O navegador bloqueou a nova aba. Permite pop-ups para este site.");
    return;
  }

  janela.opener = null;

  if (btn) btn.disabled = true;

  try {
    const user = auth.currentUser;

    if (!user) {
      throw new Error("A sessão terminou. Inicia sessão novamente.");
    }

    const token = await user.getIdToken(true);

    const resposta = await fetch(
      `${API_URL}/pagamentos/${encodeURIComponent(id)}/comprovativo`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`
        }
      }
    );

    if (!resposta.ok) {
      const texto = await resposta.text();
      let dados = {};

      try {
        dados = texto ? JSON.parse(texto) : {};
      } catch {
        dados = {};
      }

      throw new Error(
        dados.erro ||
        dados.mensagem ||
        dados.message ||
        `Erro ${resposta.status} ao consultar comprovativo.`
      );
    }

    const ficheiro = await resposta.blob();

    if (!ficheiro.size) {
      throw new Error("O comprovativo recebido está vazio.");
    }

    const url = URL.createObjectURL(ficheiro);
    janela.location.href = url;

    window.setTimeout(() => URL.revokeObjectURL(url), 120000);

    aviso("Comprovativo carregado com sucesso.", true);

  } catch (erro) {
    console.error("Erro ao consultar comprovativo:", erro);
    janela.close();
    aviso(erro.message);

  } finally {
    if (btn) btn.disabled = false;
  }
}
function listaDe(dados) {
  if (Array.isArray(dados)) return dados;

  if (Array.isArray(dados.pagamentos)) {
    return dados.pagamentos;
  }

  if (Array.isArray(dados.dados)) {
    return dados.dados;
  }

  return [];
}

/* =====================================================
   FILTRAGEM
===================================================== */

function filtrar() {
  const estado = $("filtroEstado").value;

  const termo = $("pesquisa")
    .value
    .trim()
    .toLowerCase();

  return pagamentos

    .filter(p => {
      const passaEstado =
        estado === "todos" || p.estado === estado;

      const alvo = [
        p.nome,
        p.moradorNome,
        p.apartamento,
        p.referencia,
        p.periodo,
        p.ano
      ].join(" ").toLowerCase();

      return passaEstado && alvo.includes(termo);
    })

    .sort((a, b) =>
      (a.estado === "em_validacao" ? 0 : 1) -
      (b.estado === "em_validacao" ? 0 : 1)
    );
}

/* =====================================================
   BOTÕES DE ACÇÃO
===================================================== */

function botoes(p) {
  const id = escapar(p.id);

  const botaoComprovativo = p.temComprovativo
    ? `
      <button
        class="vp-btn view"
        type="button"
        data-acao="ver-comprovativo"
        data-id="${id}"
      >
        <i class="fa-solid fa-file-invoice"></i>
        Ver comprovativo
      </button>
    `
    : `<span class="vp-sub">Sem comprovativo</span>`;

  const acoesPagamento = p.estado === "em_validacao"
    ? `
      <button class="vp-btn approve" type="button"
        data-acao="aprovar" data-id="${id}">
        <i class="fa-solid fa-check"></i>
        Aprovar
      </button>

      <button class="vp-btn danger" type="button"
        data-acao="rejeitar" data-id="${id}">
        <i class="fa-solid fa-xmark"></i>
        Rejeitar
      </button>
    `
    : "";

  return `
    <div class="vp-actions">
      ${botaoComprovativo}
      ${acoesPagamento}
    </div>
  `;
}

/* =====================================================
   RENDERIZAÇÃO
===================================================== */

function renderizar() {
  const pendentes = pagamentos.filter(
    p => p.estado === "em_validacao"
  );

  const aprovados = pagamentos.filter(
    p => p.estado === "aprovado"
  );

  const rejeitados = pagamentos.filter(
    p => p.estado === "rejeitado"
  );

  $("totalPendentes").textContent = pendentes.length;

  $("totalAprovados").textContent = aprovados.length;

  $("totalRejeitados").textContent = rejeitados.length;

  $("valorAprovado").textContent = kz(
    aprovados.reduce(
      (s, p) => s + Number(p.valor || 0),
      0
    )
  );

  const itens = filtrar();

  const tbody = $("listaPagamentos");

  const mobile = $("listaPagamentosMobile");

  if (!itens.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" class="vp-empty">
          Não existem pagamentos para apresentar.
        </td>
      </tr>
    `;

    mobile.innerHTML = `
      <div class="vp-empty">
        Não existem pagamentos para apresentar.
      </div>
    `;

    return;
  }

  tbody.innerHTML = itens.map(p => `
    <tr>

      <td>
        <span class="vp-person">
          ${escapar(p.nome || p.moradorNome || "Morador")}
        </span>

        <span class="vp-sub">
          ${escapar(p.apartamento || "Apartamento não indicado")}
        </span>
      </td>

      <td>${escapar(tipoLabel(p))}</td>

      <td>${escapar(p.referencia || "—")}</td>

      <td><strong>${kz(p.valor)}</strong></td>

      <td>${escapar(dataPt(p.criadoEm))}</td>

      <td>
        <span class="vp-pill ${escapar(p.estado)}">
          ${escapar(estadoLabel(p.estado))}
        </span>
      </td>

      <td>${botoes(p)}</td>

    </tr>
  `).join("");

  mobile.innerHTML = itens.map(p => `
    <article class="vp-mobile-card">

      <div class="vp-mobile-top">

        <strong>
          ${escapar(p.nome || p.moradorNome || "Morador")}
          ·
          ${escapar(p.apartamento || "—")}
        </strong>

        <span class="vp-pill ${escapar(p.estado)}">
          ${escapar(estadoLabel(p.estado))}
        </span>

      </div>

      <p>
        ${escapar(tipoLabel(p))}<br>
        Referência: ${escapar(p.referencia || "—")}<br>
        Data: ${escapar(dataPt(p.criadoEm))}
      </p>

      <strong>${kz(p.valor)}</strong>

      ${botoes(p)}

    </article>
  `).join("");
}

/* =====================================================
   CARREGAR PAGAMENTOS
===================================================== */

async function carregar() {
  $("actualizarBtn").disabled = true;

  try {
    const dados = await pedido("/pagamentos");

    pagamentos = listaDe(dados);

    renderizar();

    esconderAviso();

  } catch (e) {
    console.error("Erro ao carregar pagamentos:", e);
    aviso(e.message);

  } finally {
    $("actualizarBtn").disabled = false;
  }
}

/* =====================================================
   APROVAR PAGAMENTO
===================================================== */

async function aprovar(id) {
  const p = pagamentos.find(x => x.id === id);

  if (!p || p.estado !== "em_validacao") return;

  const confirma = window.confirm(
    `Confirmas a aprovação de ${kz(p.valor)} referente ao apartamento ${p.apartamento || "indicado"}? Esta acção actualizará as quotas.`
  );

  if (!confirma) return;

  try {
    await pedido(
      `/pagamentos/${encodeURIComponent(id)}/aprovar`,
      {
        method: "PATCH",
        body: JSON.stringify({})
      }
    );

    aviso(
      "Pagamento aprovado e quotas actualizadas.",
      true
    );

    await carregar();

  } catch (e) {
    console.error("Erro ao aprovar pagamento:", e);
    aviso(e.message);
  }
}

/* =====================================================
   REJEITAR PAGAMENTO
===================================================== */

function abrirRejeicao(id) {
  const p = pagamentos.find(x => x.id === id);

  if (!p || p.estado !== "em_validacao") return;

  pagamentoParaRejeitar = id;

  $("justificacao").value = "";

  $("dialogRejeitar").showModal();
}

async function rejeitar(evento) {
  evento.preventDefault();

  if (!pagamentoParaRejeitar) return;

  const justificacao = $("justificacao")
    .value
    .trim();

  if (!justificacao) return;

  const btn = $("confirmarRejeicao");

  btn.disabled = true;

  try {
    await pedido(
      `/pagamentos/${encodeURIComponent(pagamentoParaRejeitar)}/rejeitar`,
      {
        method: "PATCH",
        body: JSON.stringify({
          justificacao
        })
      }
    );

    $("dialogRejeitar").close();

    pagamentoParaRejeitar = null;

    aviso(
      "Pagamento rejeitado. A justificação ficou registada.",
      true
    );

    await carregar();

  } catch (e) {
    console.error("Erro ao rejeitar pagamento:", e);
    aviso(e.message);

  } finally {
    btn.disabled = false;
  }
}

/* =====================================================
   EVENTOS
===================================================== */

function configurar() {
  $("actualizarBtn").addEventListener(
    "click",
    carregar
  );

  $("filtroEstado").addEventListener(
    "change",
    renderizar
  );

  $("pesquisa").addEventListener(
    "input",
    renderizar
  );

  $("formRejeitar").addEventListener(
    "submit",
    rejeitar
  );

  $("fecharDialog").addEventListener(
    "click",
    () => $("dialogRejeitar").close()
  );

  $("cancelarRejeicao").addEventListener(
    "click",
    () => $("dialogRejeitar").close()
  );

  document.addEventListener("click", e => {
    const btn = e.target.closest("button[data-acao]");

    if (!btn) return;

    if (btn.dataset.acao === "aprovar") {
      aprovar(btn.dataset.id);
    }

    if (btn.dataset.acao === "rejeitar") {
      abrirRejeicao(btn.dataset.id);
    }

    if (btn.dataset.acao === "ver-comprovativo") {
      verComprovativo(btn.dataset.id, btn);
    }
  });

  $("logoutBtn")?.addEventListener(
    "click",
    async () => {
      try {
        await signOut(auth);

        window.location.href = "login.html";

      } catch (e) {
        aviso(`Não foi possível terminar a sessão: ${e.message}`);
      }
    }
  );

  $("menuToggle")?.addEventListener(
    "click",
    () => $("sidebar")?.classList.toggle("active")
  );
}

/* =====================================================
   AUTENTICAÇÃO E AUTORIZAÇÃO
===================================================== */

onAuthStateChanged(auth, async user => {
  if (!user) {
    window.location.href = "login.html";
    return;
  }

  try {
    // O servidor valida a função do utilizador.
    const estado = await pedido("/estado");

    const perfil =
      estado.utilizador ||
      estado.perfil ||
      {};

    // O token autenticado é a fonte principal da função.
    const token = await user.getIdTokenResult(true);

    const role = token.claims.role || perfil.role || estado.role;

    if (!["admin", "super_admin"].includes(role)) {
      aviso("Acesso reservado à administração.");

      $("actualizarBtn").disabled = true;

      return;
    }

    configurar();

    await carregar();

  } catch (e) {
    console.error("Erro na autenticação:", e);
    aviso(e.message);
  }
});
