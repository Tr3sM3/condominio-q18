const express = require("express");
const router = express.Router();

const { auth, db, FieldValue } = require("../firebase-admin.cjs");
const {
  verificarConta,
} = require("../middleware/autenticacao.cjs");
const { respostaErro } = require("../utils/respostas.cjs");
const {
  validarPassword,
} = require("../utils/validacoes.cjs");
const { registarAtividade } = require("../utils/actividade.cjs");

router.post("/alterar-password", verificarConta, async (req, res) => {
  try {
    const { novaPassword } = req.body;

    if (!validarPassword(novaPassword)) {
      return respostaErro(
        res,
        400,
        "A palavra-passe deve ter entre 10 e 128 caracteres, incluindo maiúscula, minúscula e número."
      );
    }

    const utilizadorAuth = await auth.getUser(req.uid);
    const role = utilizadorAuth.customClaims?.role;

    if (!["super_admin", "admin", "resident"].includes(role)) {
      return respostaErro(res, 403, "Perfil de acesso inválido.");
    }

    const perfilRef = db.collection("utilizadores").doc(req.uid);
    const perfilDoc = await perfilRef.get();

    if (!perfilDoc.exists) {
      return respostaErro(res, 404, "Perfil de utilizador não encontrado.");
    }

    await auth.updateUser(req.uid, {
      password: novaPassword,
    });

    await auth.setCustomUserClaims(req.uid, {
      ...(utilizadorAuth.customClaims || {}),
      role,
      mustChangePassword: false,
    });

    await perfilRef.update({
      deveAlterarPassword: false,
      actualizadoEm: FieldValue.serverTimestamp(),
    });

    await registarAtividade({
      uid: req.uid,
      nome: perfilDoc.data().nome || "",
      role,
      acao: "ALTERAR_PASSWORD",
      descricao: "Palavra-passe alterada pelo próprio utilizador.",
    });

    return res.json({
      sucesso: true,
      mensagem: "Palavra-passe alterada com sucesso.",
    });
  } catch (erro) {
    console.error("Erro ao alterar palavra-passe:", erro);
    return respostaErro(
      res,
      500,
      "Não foi possível alterar a palavra-passe."
    );
  }
});

module.exports = router;