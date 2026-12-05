const {
    auth,
    db
} = require("../firebase-admin.cjs");

const {
    ROLES,
    SUPER_ADMIN_UID
} = require("../config/condominio.cjs");

const {
    respostaErro
} = require("../utils/respostas.cjs");

async function verificarConta(req, res, next) {
    try {
        const cabecalho = req.headers.authorization || "";

        if (!cabecalho.startsWith("Bearer ")) {
            return respostaErro(
                res,
                401,
                "Sessão não autorizada."
            );
        }

        const token = cabecalho.substring(7);
        const decoded = await auth.verifyIdToken(token);
        const utilizadorAuth = await auth.getUser(decoded.uid);

        if (utilizadorAuth.disabled) {
            return respostaErro(
                res,
                403,
                "Esta conta encontra-se desactivada."
            );
        }

        // Utilizar sempre as permissões actuais do Firebase.
        const role = utilizadorAuth.customClaims?.role;

        if (!ROLES.includes(role)) {
            return respostaErro(
                res,
                403,
                "Não tens permissão para aceder a esta área."
            );
        }

        req.uid = decoded.uid;
        req.role = role;
        req.decoded = decoded;
        req.utilizadorAuth = utilizadorAuth;

        return next();

    } catch (erro) {
        console.error("Erro de autenticação:", erro);

        return respostaErro(
            res,
            401,
            "Sessão inválida ou expirada."
        );
    }
}

function verificarAdministrador(req, res, next) {
    if (!["super_admin", "admin"].includes(req.role)) {
        return respostaErro(
            res,
            403,
            "Apenas administradores podem executar esta operação."
        );
    }

    return next();
}

function verificarSuperAdministrador(req, res, next) {
    if (
        req.role !== "super_admin" ||
        req.uid !== SUPER_ADMIN_UID
    ) {
        return respostaErro(
            res,
            403,
            "Apenas o Super Administrador principal pode executar esta operação."
        );
    }

    return next();
}

async function verificarContaComAlteracaoPendente(req, res, next) {
    try {
        const utilizadorDoc = await db
            .collection("utilizadores")
            .doc(req.uid)
            .get();

        const dados = utilizadorDoc.exists
            ? utilizadorDoc.data()
            : {};

        const deveAlterar =
            req.utilizadorAuth.customClaims?.mustChangePassword === true ||
            dados.deveAlterarPassword === true;

        if (deveAlterar) {
            return respostaErro(
                res,
                403,
                "Deves alterar a tua palavra-passe antes de continuar."
            );
        }

        return next();

    } catch (erro) {
        console.error(
            "Erro ao verificar estado da palavra-passe:",
            erro
        );

        return respostaErro(
            res,
            500,
            "Não foi possível verificar o estado da tua conta."
        );
    }
}

module.exports = {
    verificarConta,
    verificarAdministrador,
    verificarSuperAdministrador,
    verificarContaComAlteracaoPendente
};
