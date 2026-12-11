
const express = require("express");
const cors = require("cors");

const { db } = require("./api/firebase-admin.cjs");

const {
  verificarConta,
} = require("./api/middleware/autenticacao.cjs");

const app = express();

const PORT = process.env.PORT || 3000;
const HOST = "0.0.0.0";

// --------------------------------------------------
// CONFIGURAÇÃO CORS
// --------------------------------------------------

const origensPermitidas = [
  "https://condoq18.web.app",
  "https://condoq18.firebaseapp.com",
  "http://localhost:5173",
  "http://127.0.0.1:5173",
];

app.use(
  cors({
    origin(origem, callback) {
      if (!origem || origensPermitidas.includes(origem)) {
        return callback(null, true);
      }

      return callback(new Error("Origem não autorizada pelo CORS."));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "1mb" }));

// --------------------------------------------------
// ESTADO DA SESSÃO
// GET /api/estado
// --------------------------------------------------

app.get("/api/estado", verificarConta, async (req, res) => {
  try {
    const perfilDoc = await db
      .collection("utilizadores")
      .doc(req.uid)
      .get();

    const perfil = perfilDoc.exists ? perfilDoc.data() : {};

    const contaActiva =
      !req.utilizadorAuth.disabled &&
      perfil.activo !== false;

    const deveAlterarPassword =
      req.utilizadorAuth.customClaims?.mustChangePassword === true ||
      perfil.deveAlterarPassword === true;

    const utilizador = {
      nome: perfil.nome || "",
      apartamento: perfil.apartamento || "",
      ativo: contaActiva,
      activo: contaActiva,
      deveAlterarPassword,
    };

    return res.json({
      sucesso: true,
      uid: req.uid,
      role: req.role,
      activo: contaActiva,
      deveAlterarPassword,
      utilizador,
    });
  } catch (erro) {
    console.error("Erro ao consultar estado da sessão:", erro);

    return res.status(500).json({
      sucesso: false,
      erro: "Não foi possível consultar o estado da sessão.",
    });
  }
});

// --------------------------------------------------
// ROTAS DA API
// --------------------------------------------------
app.use("/api/moradores", require("./api/routes/moradores.cjs"));

app.use(
  "/api/administradores",
  require("./api/routes/administradores.cjs")
);

app.use("/api/contas", require("./api/routes/contas.cjs"));

app.use(
  "/api/actividades",
  require("./api/routes/actividades.cjs")
);

app.use("/api/quotas", require("./api/routes/quotas.cjs"));

app.use("/api/pagamentos", require("./api/routes/pagamentos.cjs"));

app.use("/api/despesas", require("./api/routes/despesas.cjs"));

app.use("/api/agregados", require("./api/routes/agregados.cjs"));
app.use("/api/comunicados", require("./api/routes/comunicados.cjs"));
app.use("/api/ocorrencias", require("./api/routes/ocorrencias.cjs"));
app.use("/api/multas", require("./api/routes/multas.cjs"));
app.use("/api/dividas-anteriores", require("./api/routes/dividas-anteriores.cjs"));

// --------------------------------------------------
// ROTA NÃO ENCONTRADA
// --------------------------------------------------

app.use((req, res) => {
  return res.status(404).json({
    sucesso: false,
    erro: "Rota não encontrada.",
    rota: req.originalUrl,
  });
});

// --------------------------------------------------
// TRATAMENTO GLOBAL DE ERROS
// --------------------------------------------------

app.use((erro, req, res, next) => {
  console.error("Erro global da API:", erro);

  if (res.headersSent) {
    return next(erro);
  }

  return res.status(500).json({
    sucesso: false,
    erro: "Ocorreu um erro interno no servidor.",
  });
});

// --------------------------------------------------
// INICIAR SERVIDOR
// --------------------------------------------------

const servidor = app.listen(PORT, HOST, () => {
  console.log("-----------------------------------------");
  console.log(" CONDOMÍNIO Q18 KILAMBA - API");
  console.log("-----------------------------------------");
  console.log(`Servidor activo em ${HOST}:${PORT}`);
  console.log(`Ambiente: ${process.env.NODE_ENV || "development"}`);
  console.log("-----------------------------------------");
});

// --------------------------------------------------
// ENCERRAMENTO CONTROLADO
// --------------------------------------------------

process.on("SIGINT", () => {
  console.log("\nA encerrar o servidor...");

  servidor.close(() => {
    console.log("Servidor encerrado.");
    process.exit(0);
  });
});
