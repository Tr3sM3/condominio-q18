const {
    db,
    FieldValue
} = require("../firebase-admin.cjs");

async function registarAtividade({
    uid,
    nome,
    role,
    acao,
    descricao,
    alvoUid = null,
    apartamento = null
}) {
    try {
        await db.collection("registos_actividade").add({
            uid,
            nome: nome || "Utilizador",
            role: role || "resident",
            acao,
            descricao,
            alvoUid,
            apartamento,
            criadoEm: FieldValue.serverTimestamp()
        });
    } catch (erro) {
        console.error(
            "Não foi possível registar a actividade:",
            erro
        );
    }
}

module.exports = {
    registarAtividade
};