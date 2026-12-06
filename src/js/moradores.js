import { API_ORIGIN as API_BASE_URL } from "./api-config.js";

import {
    onAuthStateChanged,
    getIdToken,
    signOut
} from "firebase/auth";

import {
    collection,
    getDocs,
    query,
    where,
    doc,
    getDoc
} from "firebase/firestore";

import { auth, db } from "../firebase/config.js";

/* =========================================
   CONFIGURAÇÕES
========================================= */


const elemento = id => document.getElementById(id);

const lista = elemento("listaMoradores");
const mensagem = elemento("mensagemMoradores");
const pesquisa = elemento("pesquisaMorador");
const formulario = elemento("formNovoMorador");
const botaoCriar = elemento("criarMoradorBtn");
const mensagemCriacao = elemento("mensagemCriacao");
const selectApartamento = elemento("apartamentoNovoMorador");
const credenciais = elemento("credenciaisGeradas");

let moradores = [];
let utilizadorActual = null;
let operacaoEmCurso = false;

/* =========================================
   FUNÇÕES AUXILIARES
========================================= */

function criarCelula(valor) {
    const td = document.createElement("td");
    td.textContent = valor;
    return td;
}

function normalizarEstado(morador) {
    if (typeof morador.ativo === "boolean") {
        return morador.ativo;
    }

    if (typeof morador.activo === "boolean") {
        return morador.activo;
    }

    return true;
}

function obterPassword(resultado) {
    return (
        resultado?.palavraPasseTemporaria ||
        resultado?.passwordTemporaria ||
        resultado?.credenciais?.password ||
        resultado?.credenciais?.palavraPasseTemporaria ||
        resultado?.morador?.palavraPasseTemporaria ||
        null
    );
}

function obterIdentificador(resultado, apartamento) {
    return (
        resultado?.identificador ||
        resultado?.credenciais?.identificador ||
        resultado?.morador?.apartamento ||
        apartamento
    );
}

function mostrarMensagem(elementoMensagem, texto, tipo = "info") {
    if (!elementoMensagem) return;

    elementoMensagem.textContent = texto;
    elementoMensagem.dataset.tipo = tipo;
}

/* =========================================
   COMUNICAÇÃO COM A API
========================================= */

async function chamarAPI(url, opcoes = {}) {
    if (!utilizadorActual) {
        throw new Error("Sessão administrativa não encontrada.");
    }

    const token = await getIdToken(utilizadorActual, true);

    let resposta;

    try {
        resposta = await fetch(`${API_BASE_URL}${url}`, {
            ...opcoes,
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`,
                ...(opcoes.headers || {})
            }
        });

    } catch (erro) {
        console.error("Erro de comunicação com a API:", erro);

        throw new Error(
            "Não foi possível contactar o servidor. Verifica a ligação à internet."
        );
    }

    const texto = await resposta.text();

    let dados = {};

    try {
        dados = texto ? JSON.parse(texto) : {};

    } catch {
        console.error("Resposta inválida da API:", texto);

        throw new Error(
            `O servidor devolveu uma resposta inválida (HTTP ${resposta.status}).`
        );
    }

    if (!resposta.ok || dados.sucesso === false) {
        throw new Error(
            dados.erro ||
            dados.mensagem ||
            `Erro do servidor (HTTP ${resposta.status}).`
        );
    }

    return dados;
}

/* =========================================
   INDICADORES
========================================= */

function actualizarIndicadores() {
    const total = moradores.length;

    const activas = moradores.filter(
        item => normalizarEstado(item)
    ).length;

    const desactivadas = total - activas;

    const pendentes = moradores.filter(
        item => item.deveAlterarPassword === true
    ).length;

    if (elemento("totalMoradores")) {
        elemento("totalMoradores").textContent = total;
    }

    if (elemento("contasActivas")) {
        elemento("contasActivas").textContent = activas;
    }

    if (elemento("contasDesactivadas")) {
        elemento("contasDesactivadas").textContent = desactivadas;
    }

    if (elemento("alteracaoPendente")) {
        elemento("alteracaoPendente").textContent = pendentes;
    }
}

/* =========================================
   LISTAGEM DE MORADORES
========================================= */

function mostrarMoradores(filtro = "") {
    if (!lista || !mensagem) return;

    const termo = filtro.trim().toLowerCase();

    const filtrados = moradores.filter(morador => {
        const nome = String(morador.nome || "").toLowerCase();

        const apartamento = String(
            morador.apartamento || ""
        ).toLowerCase();

        return (
            nome.includes(termo) ||
            apartamento.includes(termo)
        );
    });

    lista.replaceChildren();

    if (filtrados.length === 0) {
        mostrarMensagem(mensagem, "Nenhum morador encontrado.");
        return;
    }

    mostrarMensagem(
        mensagem,
        `${filtrados.length} morador(es) encontrado(s).`
    );

    const fragmento = document.createDocumentFragment();

    filtrados.forEach(morador => {
        const linha = document.createElement("tr");

        linha.appendChild(
            criarCelula(morador.nome || "Nome não indicado")
        );

        linha.appendChild(
            criarCelula(morador.apartamento || "Não associado")
        );

        // Estado da conta
        const estado = document.createElement("td");
        const badge = document.createElement("span");

        const ativo = normalizarEstado(morador);

        badge.className = ativo
            ? "resident-status active"
            : "resident-status inactive";

        badge.textContent = ativo
            ? "Activa"
            : "Desactivada";

        estado.appendChild(badge);

        // Estado da palavra-passe
        const password = document.createElement("td");

        password.textContent =
            morador.deveAlterarPassword === true
                ? "Alteração pendente"
                : "Actualizada";

        // Acções
        const acoes = document.createElement("td");

        acoes.className = "table-actions";

        const botaoReset = document.createElement("button");

        botaoReset.type = "button";
        botaoReset.className = "action-button reset-button";
        botaoReset.textContent = "Redefinir palavra-passe";

        botaoReset.addEventListener("click", () => {
            redefinirPassword(morador, botaoReset);
        });

        const botaoEstado = document.createElement("button");

        botaoEstado.type = "button";
        botaoEstado.className = "action-button toggle-button";

        botaoEstado.textContent = ativo
            ? "Desactivar"
            : "Activar";

        botaoEstado.addEventListener("click", () => {
            alterarEstado(morador, botaoEstado);
        });

        acoes.append(botaoReset, botaoEstado);

        linha.append(estado, password, acoes);

        fragmento.appendChild(linha);
    });

    lista.appendChild(fragmento);
}

/* =========================================
   CARREGAR MORADORES
========================================= */

async function carregarMoradores() {
    if (mensagem) {
        mostrarMensagem(mensagem, "A carregar moradores...");
    }

    try {
        const consulta = query(
            collection(db, "utilizadores"),
            where("role", "==", "resident")
        );

        const resultado = await getDocs(consulta);

        moradores = resultado.docs.map(documento => ({
            id: documento.id,
            ...documento.data()
        }));

        moradores.sort((a, b) =>
            (a.apartamento || "").localeCompare(
                b.apartamento || "",
                undefined,
                { numeric: true }
            )
        );

        actualizarIndicadores();

        mostrarMoradores(pesquisa?.value || "");

    } catch (error) {
        console.error("Erro ao carregar moradores:", error);

        mostrarMensagem(
            mensagem,
            "Não foi possível consultar os moradores. Verifica as regras do Firestore.",
            "error"
        );
    }
}

/* =========================================
   CARREGAR APARTAMENTOS DISPONÍVEIS
========================================= */

async function carregarApartamentosDisponiveis() {
    if (!selectApartamento) return;

    try {
        const resultado = await getDocs(
            collection(db, "apartamentos")
        );

        const disponiveis = resultado.docs
            .map(documento => ({
                id: documento.id,
                ...documento.data()
            }))
            .filter(apartamento =>
                !apartamento.moradorUid &&
                apartamento.estado === "disponivel"
            )
            .sort((a, b) =>
                a.id.localeCompare(
                    b.id,
                    undefined,
                    { numeric: true }
                )
            );

        selectApartamento.replaceChildren();

        const opcaoInicial = document.createElement("option");

        opcaoInicial.value = "";
        opcaoInicial.textContent = "Seleccionar apartamento";

        selectApartamento.appendChild(opcaoInicial);

        disponiveis.forEach(apartamento => {
            const opcao = document.createElement("option");

            opcao.value = apartamento.id;
            opcao.textContent = apartamento.id;

            selectApartamento.appendChild(opcao);
        });

        if (disponiveis.length === 0) {
            opcaoInicial.textContent = "Não existem apartamentos disponíveis";
        }

    } catch (error) {
        console.error("Erro ao carregar apartamentos:", error);

        mostrarMensagem(
            mensagemCriacao,
            "Não foi possível carregar os apartamentos disponíveis.",
            "error"
        );
    }
}

/* =========================================
   APRESENTAR CREDENCIAIS
========================================= */

function mostrarCredenciais(identificador, password) {
    const campoIdentificador = elemento("credencialIdentificador");
    const campoPassword = elemento("credencialPassword");

    if (
        !credenciais ||
        !campoIdentificador ||
        !campoPassword
    ) {
        throw new Error(
            "Os elementos de apresentação das credenciais não foram encontrados no HTML."
        );
    }

    if (!identificador || !password) {
        throw new Error(
            "Não foram recebidas todas as credenciais do servidor."
        );
    }

    campoIdentificador.textContent = identificador;
    campoPassword.textContent = password;

    credenciais.classList.add("show");

    credenciais.scrollIntoView({
        behavior: "smooth",
        block: "center"
    });
}

/* =========================================
   CRIAR NOVO MORADOR
========================================= */

if (formulario) {
    formulario.addEventListener("submit", async event => {
        event.preventDefault();

        if (operacaoEmCurso) return;

        const nome = elemento("nomeNovoMorador")
            ?.value.trim();

        const apartamento = selectApartamento?.value;

        if (!nome || nome.length < 3 || !apartamento) {
            mostrarMensagem(
                mensagemCriacao,
                "Preenche correctamente o nome e selecciona um apartamento.",
                "error"
            );

            return;
        }

        operacaoEmCurso = true;

        if (botaoCriar) {
            botaoCriar.disabled = true;
            botaoCriar.textContent = "A criar conta...";
        }

        mostrarMensagem(mensagemCriacao, "");

        credenciais?.classList.remove("show");

        try {
            const resultado = await chamarAPI(
                "/api/moradores",
                {
                    method: "POST",
                    body: JSON.stringify({
                        nome,
                        apartamento
                    })
                }
            );

            if (resultado.sucesso !== true) {
                throw new Error(
                    resultado.mensagem ||
                    "O servidor não confirmou a criação da conta."
                );
            }

            const identificador = obterIdentificador(
                resultado,
                apartamento
            );

            const password = obterPassword(resultado);

            if (!password) {
                console.error(
                    "Resposta da API sem palavra-passe temporária:",
                    resultado
                );

                mostrarMensagem(
                    mensagemCriacao,
                    "A conta foi criada, mas o servidor não devolveu a palavra-passe temporária. Não cries outra conta. Contacta o administrador do sistema.",
                    "error"
                );

                await carregarMoradores();

                return;
            }

            mostrarCredenciais(identificador, password);

            mostrarMensagem(
                mensagemCriacao,
                resultado.mensagem || "Morador criado com sucesso.",
                "success"
            );

            formulario.reset();

            await Promise.all([
                carregarMoradores(),
                carregarApartamentosDisponiveis()
            ]);

        } catch (error) {
            console.error("Erro ao criar morador:", error);

            mostrarMensagem(
                mensagemCriacao,
                error.message,
                "error"
            );

        } finally {
            operacaoEmCurso = false;

            if (botaoCriar) {
                botaoCriar.disabled = false;

                botaoCriar.innerHTML =
                    '<i class="fas fa-user-plus"></i> Criar conta';
            }
        }
    });
}

/* =========================================
   COPIAR CREDENCIAIS
========================================= */

const botaoCopiar = elemento("copiarCredenciaisBtn");

if (botaoCopiar) {
    botaoCopiar.addEventListener("click", async () => {
        const identificador =
            elemento("credencialIdentificador")?.textContent || "";

        const password =
            elemento("credencialPassword")?.textContent || "";

        if (!identificador || !password) {
            alert("Não existem credenciais para copiar.");
            return;
        }

        const texto =
            `Identificador: ${identificador}\n` +
            `Palavra-passe temporária: ${password}`;

        try {
            await navigator.clipboard.writeText(texto);

            alert("Credenciais copiadas com sucesso.");

        } catch (error) {
            console.error("Erro ao copiar:", error);

            alert(
                "Não foi possível copiar automaticamente. Selecciona e copia as credenciais."
            );
        }
    });
}

/* =========================================
   REDEFINIR PALAVRA-PASSE
========================================= */

async function redefinirPassword(morador, botao) {
    if (operacaoEmCurso) return;

    const confirmar = window.confirm(
        `Queres gerar uma nova palavra-passe temporária para ${morador.nome} (${morador.apartamento})?`
    );

    if (!confirmar) return;

    operacaoEmCurso = true;

    if (botao) {
        botao.disabled = true;
        botao.textContent = "A redefinir...";
    }

    try {
        const resultado = await chamarAPI(
            `/api/moradores/${encodeURIComponent(morador.id)}/redefinir-password`,
            {
                method: "POST",
                body: JSON.stringify({})
            }
        );

        const password = obterPassword(resultado);

        if (!password) {
            console.error(
                "Resposta da redefinição sem palavra-passe:",
                resultado
            );

            throw new Error(
                "O servidor não devolveu a nova palavra-passe temporária."
            );
        }

        const identificador = obterIdentificador(
            resultado,
            morador.apartamento
        );

        mostrarCredenciais(identificador, password);

        alert(
            "Palavra-passe redefinida. Entrega a nova credencial ao morador por um canal seguro."
        );

        await carregarMoradores();

    } catch (error) {
        console.error("Erro ao redefinir palavra-passe:", error);

        alert(error.message);

    } finally {
        operacaoEmCurso = false;

        if (botao) {
            botao.disabled = false;
            botao.textContent = "Redefinir palavra-passe";
        }
    }
}

/* =========================================
   ACTIVAR / DESACTIVAR MORADOR
========================================= */

async function alterarEstado(morador, botao) {
    if (operacaoEmCurso) return;

    const novoEstado = !normalizarEstado(morador);

    const acao = novoEstado ? "activar" : "desactivar";

    const confirmar = window.confirm(
        `Tens a certeza de que pretendes ${acao} a conta de ${morador.nome}?`
    );

    if (!confirmar) return;

    operacaoEmCurso = true;

    if (botao) {
        botao.disabled = true;
        botao.textContent = "A actualizar...";
    }

    try {
        const resultado = await chamarAPI(
            `/api/moradores/${encodeURIComponent(morador.id)}/estado`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    ativo: novoEstado
                })
            }
        );

        alert(
            resultado.mensagem ||
            "Estado da conta actualizado."
        );

        await carregarMoradores();

    } catch (error) {
        console.error("Erro ao alterar estado:", error);

        alert(error.message);

    } finally {
        operacaoEmCurso = false;

        if (botao) {
            botao.disabled = false;
            botao.textContent = normalizarEstado(morador)
                ? "Desactivar"
                : "Activar";
        }
    }
}

/* =========================================
   PESQUISA
========================================= */

if (pesquisa) {
    pesquisa.addEventListener("input", () => {
        mostrarMoradores(pesquisa.value);
    });
}

/* =========================================
   VALIDAR ADMINISTRADOR
========================================= */

async function validarAdministrador(user) {
    const token = await user.getIdTokenResult(true);
    const role = token.claims.role;

    if (!["super_admin", "admin"].includes(role)) {
        throw new Error(
            "Não tens autorização para gerir os moradores."
        );
    }

    const referencia = doc(db, "utilizadores", user.uid);
    const resultado = await getDoc(referencia);

    if (!resultado.exists()) {
        throw new Error(
            "O perfil do administrador não foi encontrado."
        );
    }

    const perfil = resultado.data();

    if (perfil.ativo === false) {
        throw new Error(
            "A tua conta encontra-se desactivada."
        );
    }

    if (
        token.claims.mustChangePassword === true ||
        perfil.deveAlterarPassword === true
    ) {
        window.location.replace(
            "/src/pages/alterar-password.html"
        );

        return null;
    }

    return perfil;
}

/* =========================================
   AUTENTICAÇÃO E INICIALIZAÇÃO
========================================= */


/* =========================================
   CONSULTA ADMINISTRATIVA DOS AGREGADOS
========================================= */

const listaAgregados = elemento("listaAgregados");
const mensagemAgregados = elemento("mensagemAgregados");
const pesquisaAgregados = elemento("pesquisaAgregados");
const filtroApartamentoAgregado = elemento("filtroApartamentoAgregado");
const totalAgregados = elemento("totalAgregados");

let agregadosFamiliares = [];

function formatarDataAgregado(data) {
    const valor = String(data || "").trim();

    if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
        return "Não indicada";
    }

    const partes = valor.split("-");
    return partes[2] + "/" + partes[1] + "/" + partes[0];
}

function criarCelulaAgregado(valor) {
    const td = document.createElement("td");
    td.textContent = valor || "—";
    return td;
}

function renderizarAgregados() {
    if (!listaAgregados) return;

    listaAgregados.replaceChildren();

    const termo = String(pesquisaAgregados?.value || "")
        .trim()
        .toLocaleLowerCase("pt-PT");

    const apartamentoEscolhido =
        filtroApartamentoAgregado?.value || "";

    const filtrados = agregadosFamiliares.filter(membro => {
        const apartamento = String(membro.apartamento || "");
        const nome = String(membro.nome || "");
        const parentesco = String(membro.parentesco || "");

        const correspondeApartamento =
            !apartamentoEscolhido ||
            apartamento === apartamentoEscolhido;

        const textoPesquisa = (
            nome + " " + parentesco + " " + apartamento
        ).toLocaleLowerCase("pt-PT");

        return correspondeApartamento &&
            (!termo || textoPesquisa.includes(termo));
    });

    const grupos = new Map();

    filtrados.forEach(membro => {
        const apartamento = String(
            membro.apartamento || "Apartamento não identificado"
        );

        if (!grupos.has(apartamento)) {
            grupos.set(apartamento, []);
        }

        grupos.get(apartamento).push(membro);
    });

    const apartamentosOrdenados = Array.from(grupos.keys()).sort(
        (a, b) => a.localeCompare(b, "pt-PT", { numeric: true })
    );

    if (filtrados.length === 0) {
        const vazio = document.createElement("div");
        vazio.className = "agregados-admin-vazio";

        vazio.textContent = agregadosFamiliares.length === 0
            ? "Ainda não existem membros de agregados familiares registados."
            : "Não foram encontrados membros com os filtros seleccionados.";

        listaAgregados.appendChild(vazio);
        return;
    }

    apartamentosOrdenados.forEach(apartamento => {
        const membros = grupos.get(apartamento);

        const cartao = document.createElement("article");
        cartao.className = "agregado-admin-cartao";

        const cabecalho = document.createElement("div");
        cabecalho.className = "agregado-admin-cartao-header";

        const titulo = document.createElement("h3");
        titulo.textContent = apartamento;

        const quantidade = document.createElement("span");
        quantidade.textContent =
            membros.length + (membros.length === 1 ? " membro" : " membros");

        cabecalho.append(titulo, quantidade);

        const tabelaWrapper = document.createElement("div");
        tabelaWrapper.className = "agregado-admin-tabela-wrapper";

        const tabela = document.createElement("table");
        tabela.className = "apartment-table agregado-admin-tabela";

        const thead = document.createElement("thead");
        const linhaCabecalho = document.createElement("tr");

        [
            "Nome",
            "Parentesco",
            "Data de nascimento",
            "Telefone"
        ].forEach(texto => {
            const th = document.createElement("th");
            th.textContent = texto;
            linhaCabecalho.appendChild(th);
        });

        thead.appendChild(linhaCabecalho);

        const tbody = document.createElement("tbody");

        membros.forEach(membro => {
            const linha = document.createElement("tr");

            linha.appendChild(criarCelulaAgregado(membro.nome));
            linha.appendChild(criarCelulaAgregado(membro.parentesco));
            linha.appendChild(
                criarCelulaAgregado(
                    formatarDataAgregado(membro.dataNascimento)
                )
            );
            linha.appendChild(
                criarCelulaAgregado(membro.telefone || "Não indicado")
            );

            tbody.appendChild(linha);
        });

        tabela.append(thead, tbody);
        tabelaWrapper.appendChild(tabela);
        cartao.append(cabecalho, tabelaWrapper);

        listaAgregados.appendChild(cartao);
    });
}

async function carregarAgregados() {
    if (!listaAgregados) return;

    if (mensagemAgregados) {
        mensagemAgregados.textContent =
            "A carregar agregados familiares...";
    }

    try {
        const resposta = await chamarAPI("/api/agregados");

        agregadosFamiliares = Array.isArray(resposta.membros)
            ? resposta.membros
            : [];

        if (totalAgregados) {
            totalAgregados.textContent =
                String(agregadosFamiliares.length);
        }

        if (filtroApartamentoAgregado) {
            const valorActual = filtroApartamentoAgregado.value;

            const apartamentos = [
                ...new Set(
                    agregadosFamiliares
                        .map(membro => String(membro.apartamento || "").trim())
                        .filter(Boolean)
                )
            ].sort((a, b) =>
                a.localeCompare(b, "pt-PT", { numeric: true })
            );

            filtroApartamentoAgregado.replaceChildren();

            const opcaoTodos = document.createElement("option");
            opcaoTodos.value = "";
            opcaoTodos.textContent = "Todos os apartamentos";
            filtroApartamentoAgregado.appendChild(opcaoTodos);

            apartamentos.forEach(apartamento => {
                const opcao = document.createElement("option");
                opcao.value = apartamento;
                opcao.textContent = apartamento;
                filtroApartamentoAgregado.appendChild(opcao);
            });

            filtroApartamentoAgregado.value =
                apartamentos.includes(valorActual) ? valorActual : "";
        }

        if (mensagemAgregados) {
            mensagemAgregados.textContent =
                agregadosFamiliares.length +
                (agregadosFamiliares.length === 1
                    ? " membro encontrado."
                    : " membros encontrados.");
        }

        renderizarAgregados();

    } catch (error) {
        console.error("Erro ao carregar agregados:", error);

        if (mensagemAgregados) {
            mensagemAgregados.textContent =
                error.message || "Não foi possível carregar os agregados familiares.";
        }

        if (totalAgregados) {
            totalAgregados.textContent = "—";
        }
    }
}

if (pesquisaAgregados) {
    pesquisaAgregados.addEventListener(
        "input",
        renderizarAgregados
    );
}

if (filtroApartamentoAgregado) {
    filtroApartamentoAgregado.addEventListener(
        "change",
        renderizarAgregados
    );
}

onAuthStateChanged(auth, async user => {
    if (!user) {
        window.location.replace("/");
        return;
    }

    try {
        const perfil = await validarAdministrador(user);

        if (!perfil) return;

        utilizadorActual = user;

        const nomeAdministrador = elemento("nomeAdministrador");

        if (nomeAdministrador) {
            nomeAdministrador.textContent =
                perfil.nome ||
                user.displayName ||
                user.email ||
                "Administrador";
        }

        await Promise.all([
            carregarMoradores(),
            carregarApartamentosDisponiveis()
        ]);

        await carregarAgregados();

    } catch (error) {
        console.error("Erro de autenticação:", error);

        alert(
            error.message ||
            "Não foi possível validar a sessão administrativa."
        );

        await signOut(auth);

        window.location.replace("/");
    }
});

/* =========================================
   TERMINAR SESSÃO
========================================= */

const botaoLogout = elemento("logoutBtn");

if (botaoLogout) {
    botaoLogout.addEventListener("click", async () => {
        if (!confirm("Tens a certeza de que pretendes terminar a sessão?")) {
            return;
        }

        try {
            botaoLogout.disabled = true;

            await signOut(auth);

            window.location.replace("/");

        } catch (error) {
            console.error("Erro ao terminar sessão:", error);

            alert("Não foi possível terminar a sessão.");

            botaoLogout.disabled = false;
        }
    });
}
