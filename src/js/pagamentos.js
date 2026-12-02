import { auth } from "../firebase/config.js";
import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-auth.js";

const API_URL = "/api";
const $ = (id) => document.getElementById(id);

let quotas = [];
let pagamentos = [];
let utilizador = null;

const formatarKz = (valor) => new Intl.NumberFormat("pt-AO", {
  maximumFractionDigits: 0
}).format(Number(valor || 0)) + " Kz";

const formatarData = (valor) => {
  if (!valor) return "—";
  const data = new Date(valor);
  if (Number.isNaN(data.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-AO", { day: "2-digit", month: "2-digit", year: "numeric" }).format(data);
};

function mostrarAviso(texto, tipo = "error") {
  const aviso = $("avisoEstado");
  aviso.textContent = texto;
  aviso.className = `notice ${tipo}`;
  aviso.hidden = false;
}
function esconderAviso() {
  $("avisoEstado").hidden = true;
}
function mostrarFeedback(texto, sucesso = false) {
  const el = $("mensagemFormulario");
  el.textContent = texto;
  el.className = `form-feedback${sucesso ? " success" : ""}`;
}
async function obterToken() {
  if (!auth.currentUser) throw new Error("A tua sessão terminou. Inicia sessão novamente.");
  return auth.currentUser.getIdToken();
}
async function api(caminho, opcoes = {}) {
  const token = await obterToken();
  const resposta = await fetch(`${API_URL}${caminho}`, {
    ...opcoes,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(opcoes.headers || {})
    }
  });
  let dados;
  try { dados = await resposta.json(); } catch { dados = {}; }
  if (!resposta.ok) throw new Error(dados.mensagem || dados.erro || `Erro ${resposta.status} na comunicação com o servidor.`);
  return dados;
}
function obterLista(dados, chave) {
  if (Array.isArray(dados)) return dados;
  if (Array.isArray(dados?.[chave])) return dados[chave];
  if (Array.isArray(dados?.dados)) return dados.dados;
  return [];
}
function estadoQuotaDisponivel(q) {
  return Number(q.saldo ?? (Number(q.valor || 0) - Number(q.valorPago || 0))) > 0;
}
function quotaLabel(q) {
  const saldo = Number(q.saldo ?? (Number(q.valor || 0) - Number(q.valorPago || 0)));
  return `${q.periodo} · Saldo ${formatarKz(saldo)}`;
}
function quotaSeleccionada() {
  return quotas.find(q => q.id === $("quotaSelect").value);
}
function actualizarCamposTipo() {
  const tipo = document.querySelector('input[name="tipoPagamento"]:checked')?.value || "mensal";
  const anual = tipo === "anual";
  $("mensalCampos").hidden = anual;
  $("anualCampos").hidden = !anual;
  $("quotaSelect").required = !anual;
  $("valorPagamento").required = !anual;
  $("valorGroup").hidden = anual;
  if (tipo === "mensal") {
    $("valorLabel").textContent = "Valor a pagar (Kz)";
    $("valorHint").textContent = "O valor corresponde ao saldo total da quota seleccionada.";
  } else if (tipo === "parcial") {
    $("valorLabel").textContent = "Valor parcial (Kz)";
    $("valorHint").textContent = "Introduz um valor inferior ou igual ao saldo em dívida.";
  }
  if (anual) {
    $("valorPagamento").value = "";
    $("saldoQuotaHint").textContent = "";
  } else {
    actualizarSaldoQuota();
  }
}
function actualizarSaldoQuota() {
  const q = quotaSeleccionada();
  if (!q) {
    $("saldoQuotaHint").textContent = "Selecciona uma quota para consultar o saldo.";
    $("valorPagamento").max = "";
    return;
  }
  const saldo = Number(q.saldo ?? (Number(q.valor || 0) - Number(q.valorPago || 0)));
  $("saldoQuotaHint").textContent = `Valor da quota: ${formatarKz(q.valor)} · Pago: ${formatarKz(q.valorPago)} · Saldo: ${formatarKz(saldo)}`;
  $("valorPagamento").max = String(saldo);
  $("valorPagamento").placeholder = `Máximo ${saldo}`;
  const tipo = document.querySelector('input[name="tipoPagamento"]:checked')?.value;
  if (tipo === "mensal") $("valorPagamento").value = saldo > 0 ? String(saldo) : "";
}
function renderizarQuotas() {
  const select = $("quotaSelect");
  const disponiveis = quotas.filter(estadoQuotaDisponivel);
  select.innerHTML = '<option value="">Selecciona a quota</option>';
  for (const q of disponiveis) {
    const option = document.createElement("option");
    option.value = q.id;
    option.textContent = quotaLabel(q);
    select.appendChild(option);
  }
  if (!disponiveis.length) {
    select.innerHTML = '<option value="">Não existem quotas com saldo em dívida</option>';
  }
  actualizarSaldoQuota();
}
function calcularResumo() {
  const total = quotas.reduce((s, q) => s + Number(q.valor || 0), 0);
  const pago = quotas.reduce((s, q) => s + Number(q.valorPago || 0), 0);
  const saldo = quotas.reduce((s, q) => s + Number(q.saldo ?? (Number(q.valor || 0) - Number(q.valorPago || 0))), 0);
  $("totalQuotas").textContent = formatarKz(total);
  $("totalPago").textContent = formatarKz(pago);
  $("saldoDivida").textContent = formatarKz(saldo);
}
function textoTipo(p) {
  if (p.tipo === "anual") return "Anual";
  if (p.tipo === "parcial") return "Parcial";
  return "Mensal";
}
function textoEstado(estado) {
  const mapa = { em_validacao: "Em validação", pendente: "Pendente", aprovado: "Aprovado", rejeitado: "Rejeitado" };
  return mapa[estado] || estado || "Desconhecido";
}
function renderizarPagamentos() {
  const tbody = $("listaPagamentos");
  $("contadorPagamentos").textContent = `${pagamentos.length} registo${pagamentos.length === 1 ? "" : "s"}`;
  if (!pagamentos.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Ainda não existem pagamentos registados.</td></tr>';
    return;
  }
  tbody.innerHTML = pagamentos.map(p => {
    const observacao = p.estado === "rejeitado" ? (p.justificacaoRejeicao || "Pagamento rejeitado") :
      p.estado === "em_validacao" ? "A aguardar validação da administração" :
      p.estado === "aprovado" ? "Pagamento confirmado" : "—";
    const periodo = p.tipo === "anual" ? `${p.ano} (12 meses)` : (p.periodo || (p.periodos || []).join(", "));
    return `<tr>
      <td>${formatarData(p.criadoEm)}</td>
      <td>${textoTipo(p)}</td>
      <td>${escapar(periodo)}</td>
      <td>${escapar(p.referencia || "—")}</td>
      <td><strong>${formatarKz(p.valor)}</strong></td>
      <td><span class="status-pill status-${escapar(p.estado || "pendente")}">${textoEstado(p.estado)}</span></td>
      <td>${escapar(observacao)}</td>
    </tr>`;
  }).join("");
}
function escapar(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]));
}
async function carregarDados() {
  esconderAviso();
  $("actualizarBtn").disabled = true;
  try {
    const [dadosQuotas, dadosPagamentos] = await Promise.all([
      api("/quotas"),
      api("/pagamentos")
    ]);
    quotas = obterLista(dadosQuotas, "quotas");
    pagamentos = obterLista(dadosPagamentos, "pagamentos");
    calcularResumo();
    renderizarQuotas();
    renderizarPagamentos();
  } catch (erro) {
    mostrarAviso(erro.message);
  } finally {
    $("actualizarBtn").disabled = false;
  }
}
async function submeterPagamento(evento) {
  evento.preventDefault();
  mostrarFeedback("");
  const tipo = document.querySelector('input[name="tipoPagamento"]:checked')?.value || "mensal";
  const referencia = $("referenciaPagamento").value.trim();
  if (referencia.length < 3) return mostrarFeedback("Introduz uma referência válida (mínimo 3 caracteres).");
  let corpo;
  if (tipo === "anual") {
    const ano = Number($("anoPagamento").value);
    corpo = { tipo: "anual", ano, referencia };
  } else {
    const quota = quotaSeleccionada();
    if (!quota) return mostrarFeedback("Selecciona uma quota com saldo em dívida.");
    const saldo = Number(quota.saldo ?? (Number(quota.valor || 0) - Number(quota.valorPago || 0)));
    const valor = Number($("valorPagamento").value);
    if (!Number.isSafeInteger(valor) || valor <= 0 || valor > saldo) {
      return mostrarFeedback(`Introduz um valor inteiro entre 1 e ${formatarKz(saldo)}.`);
    }
    if (tipo === "mensal" && valor !== saldo) {
      return mostrarFeedback("Para pagamento mensal, liquida o saldo total. Para pagar uma parte, selecciona Parcial.");
    }
    if (tipo === "parcial" && valor >= saldo) {
      return mostrarFeedback("O pagamento parcial deve ser inferior ao saldo total. Para liquidar tudo, selecciona Mensal.");
    }
    corpo = { tipo, quotaId: quota.id, valor, referencia };
  }

  const botao = $("submeterBtn");
  botao.disabled = true;
  botao.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> A submeter...';
  try {
    const resultado = await api("/pagamentos", {
      method: "POST",
      body: JSON.stringify(corpo)
    });
    mostrarFeedback(resultado.mensagem || "Pagamento submetido para validação.", true);
    $("formPagamento").reset();
    document.querySelector('input[name="tipoPagamento"][value="mensal"]').checked = true;
    actualizarCamposTipo();
    await carregarDados();
    mostrarAviso("O teu pedido foi registado e está em validação. O saldo só será actualizado após aprovação.", "success");
  } catch (erro) {
    mostrarFeedback(erro.message);
  } finally {
    botao.disabled = false;
    botao.innerHTML = '<i class="fa-solid fa-paper-plane"></i> Submeter para validação';
  }
}
function configurarEventos() {
  document.querySelectorAll('input[name="tipoPagamento"]').forEach(el => el.addEventListener("change", actualizarCamposTipo));
  $("quotaSelect").addEventListener("change", actualizarSaldoQuota);
  $("actualizarBtn").addEventListener("click", carregarDados);
  $("formPagamento").addEventListener("submit", submeterPagamento);
  $("logoutBtn").addEventListener("click", async () => {
    try { await signOut(auth); window.location.href = "/src/pages/login.html"; }
    catch (e) { mostrarAviso(`Não foi possível terminar a sessão: ${e.message}`); }
  });
}
onAuthStateChanged(auth, async user => {
  if (!user) {
    window.location.href = "/src/pages/login.html";
    return;
  }
  utilizador = user;
  $("nomeMorador").textContent = user.displayName || "Morador";
  try {
    const token = await user.getIdTokenResult();
    if (token.claims.role !== "resident") {
      mostrarAviso("Esta página está disponível apenas para moradores.");
      $("formPagamento").hidden = true;
      return;
    }
    // O apartamento e o nome são obtidos no perfil guardado pelo servidor, sem confiar em dados do navegador.
    const estado = await api("/estado");
    const perfil = estado.utilizador || estado.perfil || {};
    $("nomeMorador").textContent = perfil.nome || user.displayName || "Morador";
    $("apartamentoMorador").textContent = perfil.apartamento || "Morador";
    await carregarDados();
  } catch (erro) {
    mostrarAviso(erro.message);
  }
});
configurarEventos();
actualizarCamposTipo();
