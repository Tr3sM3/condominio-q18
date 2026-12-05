
const express = require("express");

const router = express.Router();

const {
  verificarConta,
  verificarSuperAdministrador,
  verificarContaComAlteracaoPendente
} = require("../middleware/autenticacao.cjs");

const { db } = require("../firebase-admin.cjs");

// GET /api/actividades
// Apenas o Super Administrador pode consultar o histórico.
router.get(
  "/",
  verificarConta,
  verificarContaComAlteracaoPendente,
  verificarSuperAdministrador,
  async (req, res) => {
    try {
      const limite = Math.min(
        Math.max(parseInt(req.query.limite, 10) || 100, 1),
        200
      );

      const snapshot = await db
        .collection("registos_actividade")
        .orderBy("criadoEm", "desc")
        .limit(limite)
        .get();

      const actividades = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data()
      }));

      return res.status(200).json({
        sucesso: true,
        total: actividades.length,
        actividades
      });
    } catch (erro) {
      console.error("Erro ao consultar actividades:", erro);

      return res.status(500).json({
        sucesso: false,
        erro: "Não foi possível consultar o histórico de actividades."
      });
    }
  }
);

module.exports = router;
