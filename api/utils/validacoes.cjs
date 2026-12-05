
const crypto = require("crypto");

const {
    PRIMEIRO_PERIODO,
    DIA_VENCIMENTO_QUOTA,
    IDS_APARTAMENTOS_Q18
} = require("../config/condominio.cjs");

function normalizarApartamento(valor) {
    return String(valor || "")
        .trim()
        .toUpperCase()
        .replace(/\s+/g, "");
}

function apartamentoValido(valor) {
    return IDS_APARTAMENTOS_Q18.has(
        normalizarApartamento(valor)
    );
}

function normalizarEmail(valor) {
    return String(valor || "")
        .trim()
        .toLowerCase();
}

function nomeValido(nome) {
    return (
        typeof nome === "string" &&
        nome.trim().length >= 3 &&
        nome.trim().length <= 120
    );
}

function gerarEmail(apartamento) {
    return `apto-${apartamento.toLowerCase()}@condoq18.local`;
}

function gerarPasswordTemporaria() {
    const caracteres =
        "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";

    let password = "";

    for (let i = 0; i < 14; i++) {
        password += caracteres[
            crypto.randomInt(0, caracteres.length)
        ];
    }

    return password + "A1!";
}

function validarPassword(password) {
    return (
        typeof password === "string" &&
        password.length >= 10 &&
        password.length <= 128 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password)
    );
}

function periodoValido(periodo) {
    return (
        typeof periodo === "string" &&
        /^\d{4}-(0[1-9]|1[0-2])$/.test(periodo) &&
        periodo >= PRIMEIRO_PERIODO
    );
}

function obterDataVencimento(periodo) {
    if (!periodoValido(periodo)) {
        throw new Error("Período inválido.");
    }

    const [ano, mes] = periodo.split("-").map(Number);

    return new Date(
        ano,
        mes - 1,
        DIA_VENCIMENTO_QUOTA,
        23,
        59,
        59,
        999
    );
}

function dataISO(timestamp) {
    return timestamp?.toDate
        ? timestamp.toDate().toISOString()
        : null;
}

function normalizarReferencia(valor) {
    return String(valor || "")
        .trim()
        .replace(/\s+/g, "")
        .toUpperCase();
}

function gerarIdReferencia(referencia) {
    return crypto
        .createHash("sha256")
        .update(normalizarReferencia(referencia))
        .digest("hex");
}

function obterPeriodosDoAno(ano) {
    return Array.from(
        { length: 12 },
        (_, indice) =>
            `${ano}-${String(indice + 1).padStart(2, "0")}`
    );
}

function calcularSaldo(valor, valorPago) {
    return Math.max(0, valor - valorPago);
}

function obterEstadoQuota(valor, valorPago, dataVencimento) {
    const saldo = calcularSaldo(valor, valorPago);

    if (saldo === 0) {
        return "paga";
    }

    if (valorPago > 0) {
        return "parcialmente_paga";
    }

    const vencimento = dataVencimento?.toDate
        ? dataVencimento.toDate()
        : null;

    if (vencimento && vencimento.getTime() < Date.now()) {
        return "em_atraso";
    }

    return "pendente";
}

module.exports = {
    normalizarApartamento,
    apartamentoValido,
    normalizarEmail,
    nomeValido,
    gerarEmail,
    gerarPasswordTemporaria,
    validarPassword,
    periodoValido,
    obterDataVencimento,
    dataISO,
    normalizarReferencia,
    gerarIdReferencia,
    obterPeriodosDoAno,
    calcularSaldo,
    obterEstadoQuota
};
