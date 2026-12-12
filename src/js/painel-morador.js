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

async function api(caminho, opcoes = {}) {
    if (!auth.currentUser) {
        throw new Error("A sessão terminou. Inicia sessão novamente.");
    }

    const token = await auth.currentUser.getIdToken(true);

    const metodo = String(opcoes.method || "GET").toUpperCase();
    const headers = {
        Authorization: `Bearer ${token}`,
        ...(opcoes.headers || {})
    };

    const corpo = opcoes.body;

    if (corpo && !(corpo instanceof FormData)) {
        headers["Content-Type"] = "application/json";
    }

    let resposta;

    try {
        resposta = await fetch(`${API_URL}${caminho}`, {
            ...opcoes,
            method: metodo,
            headers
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
   DIVIDAS ANTERIORES DO MORADOR
===================================================== */

function formatarValorDivida(valor) {
    return new Intl.NumberFormat("pt-AO", {
        maximumFractionDigits: 0
    }).format(Number(valor) || 0) + " Kz";
}

function escaparTextoDivida(valor) {
    return String(valor ?? "").replace(/[&<>"']/g, caractere => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[caractere]);
}

async function carregarDividaAnterior() {
    const contentor = $("listaDividaAnterior");
    if (!contentor) return;

    contentor.innerHTML = `
        <div class="divida-estado-carregamento">
            A consultar dívidas e pagamentos...
        </div>
    `;

    try {
        const [respostaDividas, respostaPagamentos] = await Promise.all([
            api("/dividas-anteriores"),
            api("/dividas-anteriores/pagamentos")
        ]);

        const dividas = Array.isArray(respostaDividas.dividas)
            ? respostaDividas.dividas
            : [];

        const pagamentos = Array.isArray(respostaPagamentos.pagamentos)
            ? respostaPagamentos.pagamentos
            : [];

        const pagamentoPendente = pagamentos.find(
            pagamento => pagamento.estado === "em_validacao"
        );

        if (dividas.length === 0) {
            contentor.innerHTML = `
                <div class="divida-estado-vazio">
                    <i class="fa-solid fa-circle-check"></i>
                    <strong>Não tens dívida anterior registada.</strong>
                    <p>Se precisares de esclarecimentos, contacta a Administração.</p>
                </div>
                ${renderizarHistoricoDividas(pagamentos)}
            `;
            return;
        }

        contentor.innerHTML = dividas.map(divida => {
            const original = Number(divida.valorOriginal) || 0;
            const pago = Number(divida.valorPago) || 0;
            const saldo = Number(divida.saldo) || 0;

            const estados = {
                em_aberto: "Em aberto",
                parcialmente_paga: "Parcialmente paga",
                paga: "Paga"
            };

            const estado = estados[divida.estado] || "Por confirmar";
            const meses = Array.isArray(divida.meses) ? divida.meses : [];

            const listaMeses = meses.length ? `
                <div class="divida-meses">
                    <strong>Períodos registados</strong>
                    <ul>
                        ${meses.map(mes => `
                            <li>
                                <span>${escaparTextoDivida(mes.periodo || "")}</span>
                                <strong>${formatarValorDivida(mes.valor)}</strong>
                            </li>
                        `).join("")}
                    </ul>
                </div>
            ` : "";

            const pagamentoDestaDivida = pagamentos.find(
                pagamento => pagamento.dividaId === divida.id
            );

            let areaPagamento = "";

            if (saldo <= 0 || divida.estado === "paga") {
                areaPagamento = `
                    <div class="divida-pagamento-concluido">
                        <i class="fa-solid fa-circle-check"></i>
                        Esta dívida não tem saldo em aberto.
                    </div>
                `;
            } else if (
                pagamentoDestaDivida &&
                pagamentoDestaDivida.estado === "em_validacao"
            ) {
                const temComprovativo = Boolean(
                    pagamentoDestaDivida.comprovativo?.key
                );

                areaPagamento = `
                    <div class="divida-pagamento-pendente">
                        <strong>Pagamento em validação</strong>
                        <p>
                            Valor submetido:
                            ${formatarValorDivida(pagamentoDestaDivida.valor)}
                        </p>
                        <p>
                            Referência:
                            ${escaparTextoDivida(pagamentoDestaDivida.referencia)}
                        </p>
                        <p>
                            ${temComprovativo
                                ? "Comprovativo enviado. Aguarda a validação da Administração."
                                : "O pagamento foi registado, mas falta enviar o comprovativo."}
                        </p>
                        ${!temComprovativo ? `
                            <form class="form-comprovativo-divida"
                                  data-pagamento-id="${escaparTextoDivida(pagamentoDestaDivida.id)}">
                                <label>
                                    Seleccionar comprovativo
                                    <input
                                        type="file"
                                        name="comprovativo"
                                        accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                                        required
                                    >
                                </label>
                                <button type="submit">Enviar comprovativo</button>
                            </form>
                        ` : ""}
                    </div>
                `;
            } else if (pagamentoPendente) {
                areaPagamento = `
                    <div class="divida-pagamento-pendente">
                        <strong>Já existe um pagamento em validação.</strong>
                        <p>
                            Aguarda a análise da Administração antes de submeter
                            outro pagamento.
                        </p>
                    </div>
                `;
            } else {
                areaPagamento = `
                    <form class="form-pagamento-divida"
                          data-divida-id="${escaparTextoDivida(divida.id)}"
                          data-saldo="${saldo}">
                        <h5>Regularizar esta dívida</h5>

                        <div class="divida-campo-valor">
                            <span>Valor total a pagar</span>
                            <strong>${formatarValorDivida(saldo)}</strong>
                        </div>

                        <label>
                            Referência da transferência
                            <input
                                type="text"
                                name="referencia"
                                minlength="3"
                                maxlength="100"
                                placeholder="Introduz a referência bancária"
                                required
                            >
                        </label>

                        <label>
                            Comprovativo de pagamento
                            <input
                                type="file"
                                name="comprovativo"
                                accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
                                required
                            >
                        </label>

                        <p class="divida-aviso-integral">
                            O pagamento deve corresponder ao saldo total da dívida.
                        </p>

                        <button type="submit">
                            Submeter pagamento
                        </button>
                    </form>
                `;
            }

            return `
                <div class="divida-anterior-detalhe">
                    <div class="divida-anterior-topo">
                        <div>
                            <span class="divida-anterior-etiqueta">
                                SITUAÇÃO DA DÍVIDA
                            </span>
                            <h4>${escaparTextoDivida(divida.descricao || "Dívida anterior")}</h4>
                        </div>
                        <span class="divida-estado-badge ${escaparTextoDivida(divida.estado || "")}">
                            ${estado}
                        </span>
                    </div>

                    <div class="divida-valores-grid">
                        <div class="divida-valor-item">
                            <span>Valor original</span>
                            <strong>${formatarValorDivida(original)}</strong>
                        </div>
                        <div class="divida-valor-item">
                            <span>Total pago</span>
                            <strong>${formatarValorDivida(pago)}</strong>
                        </div>
                        <div class="divida-valor-item divida-saldo">
                            <span>Saldo em falta</span>
                            <strong>${formatarValorDivida(saldo)}</strong>
                        </div>
                    </div>

                    ${listaMeses}
                    ${areaPagamento}
                </div>
            `;
        }).join("");

        ligarFormulariosDividas();
        contentor.insertAdjacentHTML(
            "beforeend",
            renderizarHistoricoDividas(pagamentos)
        );

    } catch (erro) {
        console.error("Erro ao consultar dívida anterior:", erro);

        contentor.innerHTML = `
            <div class="divida-estado-erro">
                <i class="fa-solid fa-triangle-exclamation"></i>
                <strong>Não foi possível consultar as tuas dívidas.</strong>
                <p>${escaparTextoDivida(erro.message || "Tenta novamente mais tarde.")}</p>
                <button type="button" id="tentarDividaNovamente">
                    Tentar novamente
                </button>
            </div>
        `;

        $("tentarDividaNovamente")?.addEventListener(
            "click",
            carregarDividaAnterior
        );
    }
}

function renderizarHistoricoDividas(pagamentos) {
    if (!pagamentos.length) return "";

    const estados = {
        em_validacao: "Em validação",
        aprovado: "Aprovado",
        rejeitado: "Rejeitado"
    };

    return `
        <div class="divida-historico">
            <h4>Histórico de pagamentos</h4>
            ${pagamentos.map(pagamento => `
                <div class="divida-historico-item">
                    <div>
                        <strong>${formatarValorDivida(pagamento.valor)}</strong>
                        <span>
                            Referência:
                            ${escaparTextoDivida(pagamento.referencia || "—")}
                        </span>
                    </div>
                    <span class="divida-historico-estado">
                        ${estados[pagamento.estado] || "Por confirmar"}
                    </span>
                    ${pagamento.estado === "rejeitado" && pagamento.justificativa ? `
                        <p>
                            Motivo:
                            ${escaparTextoDivida(pagamento.justificativa)}
                        </p>
                    ` : ""}
                </div>
            `).join("")}
        </div>
    `;
}

function ligarFormulariosDividas() {
    document.querySelectorAll(".form-pagamento-divida").forEach(formulario => {
        formulario.addEventListener("submit", async evento => {
            evento.preventDefault();

            const botao = formulario.querySelector('button[type="submit"]');
            const ficheiro = formulario.querySelector('input[type="file"]')?.files?.[0];
            const referencia = formulario.querySelector('[name="referencia"]')?.value?.trim();
            const dividaId = formulario.dataset.dividaId;
            const saldo = Number(formulario.dataset.saldo);

            if (!ficheiro || !referencia || !dividaId || !Number.isSafeInteger(saldo) || saldo <= 0) {
                alert("Verifica a referência, o valor e o comprovativo.");
                return;
            }

            if (ficheiro.size > 5 * 1024 * 1024) {
                alert("O comprovativo não pode ultrapassar 5 MB.");
                return;
            }

            botao.disabled = true;
            botao.textContent = "A submeter...";

            try {
                const resultado = await api("/dividas-anteriores/pagamentos", {
                    method: "POST",
                    body: JSON.stringify({
                        dividaId,
                        valor: saldo,
                        referencia
                    })
                });

                const pagamentoId = resultado.pagamento?.id;

                if (!pagamentoId) {
                    throw new Error(
                        "O pagamento foi registado, mas não foi devolvido o identificador. Contacta a Administração."
                    );
                }

                const dados = new FormData();
                dados.append("comprovativo", ficheiro);

                await api(
                    `/dividas-anteriores/pagamentos/${encodeURIComponent(pagamentoId)}/comprovativo`,
                    {
                        method: "POST",
                        body: dados
                    }
                );

                alert("Pagamento submetido e comprovativo enviado. Aguarda a validação da Administração.");
                await carregarDividaAnterior();

            } catch (erro) {
                alert(
                    erro.message ||
                    "Não foi possível concluir a submissão."
                );

                await carregarDividaAnterior();
            } finally {
                if (botao.isConnected) {
                    botao.disabled = false;
                    botao.textContent = "Submeter pagamento";
                }
            }
        });
    });

    document.querySelectorAll(".form-comprovativo-divida").forEach(formulario => {
        formulario.addEventListener("submit", async evento => {
            evento.preventDefault();

            const botao = formulario.querySelector('button[type="submit"]');
            const ficheiro = formulario.querySelector('input[type="file"]')?.files?.[0];
            const pagamentoId = formulario.dataset.pagamentoId;

            if (!ficheiro || !pagamentoId) {
                alert("Selecciona o comprovativo.");
                return;
            }

            if (ficheiro.size > 5 * 1024 * 1024) {
                alert("O comprovativo não pode ultrapassar 5 MB.");
                return;
            }

            botao.disabled = true;
            botao.textContent = "A enviar...";

            try {
                const dados = new FormData();
                dados.append("comprovativo", ficheiro);

                await api(
                    `/dividas-anteriores/pagamentos/${encodeURIComponent(pagamentoId)}/comprovativo`,
                    {
                        method: "POST",
                        body: dados
                    }
                );

                alert("Comprovativo enviado com sucesso.");
                await carregarDividaAnterior();

            } catch (erro) {
                alert(erro.message || "Não foi possível enviar o comprovativo.");
                botao.disabled = false;
                botao.textContent = "Enviar comprovativo";
            }
        });
    });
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

    // Consultar apenas a dívida do apartamento desta conta.
    void carregarDividaAnterior();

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


