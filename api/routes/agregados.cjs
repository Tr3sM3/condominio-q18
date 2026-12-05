const express = require("express");
const { db, FieldValue } = require("../firebase-admin.cjs");

const {
    verificarConta,
    verificarContaComAlteracaoPendente
} = require("../middleware/autenticacao.cjs");

const router = express.Router();
const COLECCAO = "agregados_familiares";

function erro(res, status, mensagem) {
    return res.status(status).json({
        sucesso: false,
        erro: mensagem
    });
}

async function verificarMorador(req, res, next) {
    try {
        if (req.role !== "resident") {
            return erro(
                res,
                403,
                "Apenas moradores podem gerir o seu agregado familiar."
            );
        }

        const perfilDoc = await db
            .collection("utilizadores")
            .doc(req.uid)
            .get();

        if (!perfilDoc.exists) {
            return erro(res, 404, "Perfil do morador não encontrado.");
        }

        const perfil = perfilDoc.data() || {};

        if (perfil.activo === false || perfil.ativo === false) {
            return erro(res, 403, "A conta do morador está desactivada.");
        }

        const apartamento = String(perfil.apartamento || "").trim();

        if (!apartamento) {
            return erro(res, 400, "A conta não tem um apartamento associado.");
        }

        req.apartamentoMorador = apartamento;

        return next();
    } catch (erroInterno) {
        console.error("Erro ao validar morador do agregado:", erroInterno);
        return erro(res, 500, "Não foi possível validar a conta do morador.");
    }
}

function validarDados(dados) {
    const nome = String(dados.nome || "").trim();
    const parentesco = String(dados.parentesco || "").trim();
    const dataNascimento = String(dados.dataNascimento || "").trim();
    const telefone = String(dados.telefone || "").trim();

    if (nome.length < 2 || nome.length > 100) {
        return { erro: "O nome deve ter entre 2 e 100 caracteres." };
    }

    if (parentesco.length < 2 || parentesco.length > 40) {
        return { erro: "Indica o grau de parentesco (2 a 40 caracteres)." };
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(dataNascimento)) {
        return { erro: "Indica uma data de nascimento válida." };
    }

    const data = new Date(`${dataNascimento}T00:00:00Z`);

    if (
        Number.isNaN(data.getTime()) ||
        data.toISOString().slice(0, 10) !== dataNascimento ||
        data > new Date()
    ) {
        return { erro: "A data de nascimento não é válida." };
    }

    if (telefone.length > 25) {
        return { erro: "O contacto telefónico não pode exceder 25 caracteres." };
    }

    return {
        dados: {
            nome,
            parentesco,
            dataNascimento,
            telefone
        }
    };
}

// Listar agregados: administradores consultam todos; moradores apenas o seu.
router.get(
    "/",
    verificarConta,
    verificarContaComAlteracaoPendente,
    async (req, res) => {
        try {
            // Administradores e super administradores podem consultar todos.
            if (["admin", "super_admin"].includes(req.role)) {
                const snapshot = await db.collection(COLECCAO).get();

                const membros = snapshot.docs
                    .map(documento => ({
                        id: documento.id,
                        ...documento.data()
                    }))
                    .sort((a, b) => {
                        const comparacaoApartamento =
                            String(a.apartamento || "").localeCompare(
                                String(b.apartamento || ""),
                                "pt",
                                { numeric: true }
                            );

                        if (comparacaoApartamento !== 0) {
                            return comparacaoApartamento;
                        }

                        return String(a.nome || "").localeCompare(
                            String(b.nome || ""),
                            "pt"
                        );
                    });

                return res.json({
                    sucesso: true,
                    total: membros.length,
                    membros
                });
            }

            // Os restantes utilizadores não podem consultar os agregados.
            if (req.role !== "resident") {
                return erro(
                    res,
                    403,
                    "Não tens permissão para consultar os agregados."
                );
            }

            // Consultar o perfil do morador.
            const perfilDoc = await db
                .collection("utilizadores")
                .doc(req.uid)
                .get();

            if (!perfilDoc.exists) {
                return erro(res, 404, "Perfil do morador não encontrado.");
            }

            const perfil = perfilDoc.data() || {};

            if (perfil.activo === false || perfil.ativo === false) {
                return erro(res, 403, "A conta do morador está desactivada.");
            }

            const apartamento = String(perfil.apartamento || "").trim();

            if (!apartamento) {
                return erro(res, 400, "Apartamento não identificado.");
            }

            const snapshot = await db
                .collection(COLECCAO)
                .where("moradorUid", "==", req.uid)
                .get();

            const membros = snapshot.docs
                .map(documento => ({
                    id: documento.id,
                    ...documento.data()
                }))
                .filter(membro => membro.apartamento === apartamento)
                .sort((a, b) =>
                    String(a.nome || "").localeCompare(
                        String(b.nome || ""),
                        "pt"
                    )
                );

            return res.json({
                sucesso: true,
                total: membros.length,
                membros
            });
        } catch (erroInterno) {
            console.error("Erro ao listar agregados:", erroInterno);
            return erro(
                res,
                500,
                "Não foi possível carregar os agregados familiares."
            );
        }
    }
);
// Adicionar um membro ao agregado do morador autenticado.
router.post("/", verificarConta, verificarContaComAlteracaoPendente, verificarMorador, async (req, res) => {
    try {
        const validacao = validarDados(req.body || {});

        if (validacao.erro) {
            return erro(res, 400, validacao.erro);
        }

        const snapshot = await db
            .collection(COLECCAO)
            .where("moradorUid", "==", req.uid)
            .get();

        const totalDoApartamento = snapshot.docs.filter(documento =>
            documento.data().apartamento === req.apartamentoMorador
        ).length;

        if (totalDoApartamento >= 30) {
            return erro(res, 400, "O limite de 30 membros por agregado foi atingido.");
        }

        const agora = FieldValue.serverTimestamp();

        const documento = await db.collection(COLECCAO).add({
            ...validacao.dados,
            moradorUid: req.uid,
            apartamento: req.apartamentoMorador,
            criadoEm: agora,
            actualizadoEm: agora
        });

        return res.status(201).json({
            sucesso: true,
            mensagem: "Membro adicionado ao agregado familiar.",
            membro: {
                id: documento.id,
                ...validacao.dados,
                apartamento: req.apartamentoMorador
            }
        });
    } catch (erroInterno) {
        console.error("Erro ao adicionar membro do agregado:", erroInterno);
        return erro(res, 500, "Não foi possível adicionar o membro.");
    }
});

// Actualizar um membro, verificando sempre a propriedade do registo.
router.patch("/:id", verificarConta, verificarContaComAlteracaoPendente, verificarMorador, async (req, res) => {
    try {
        const validacao = validarDados(req.body || {});

        if (validacao.erro) {
            return erro(res, 400, validacao.erro);
        }

        const referencia = db.collection(COLECCAO).doc(req.params.id);
        const documento = await referencia.get();

        if (!documento.exists) {
            return erro(res, 404, "Membro do agregado não encontrado.");
        }

        const membro = documento.data();

        if (
            membro.moradorUid !== req.uid ||
            membro.apartamento !== req.apartamentoMorador
        ) {
            return erro(res, 403, "Não tens autorização para alterar este registo.");
        }

        await referencia.update({
            ...validacao.dados,
            actualizadoEm: FieldValue.serverTimestamp()
        });

        return res.json({
            sucesso: true,
            mensagem: "Dados do membro actualizados."
        });
    } catch (erroInterno) {
        console.error("Erro ao actualizar membro do agregado:", erroInterno);
        return erro(res, 500, "Não foi possível actualizar o membro.");
    }
});

// Remover um membro, verificando sempre a propriedade do registo.
router.delete("/:id", verificarConta, verificarContaComAlteracaoPendente, verificarMorador, async (req, res) => {
    try {
        const referencia = db.collection(COLECCAO).doc(req.params.id);
        const documento = await referencia.get();

        if (!documento.exists) {
            return erro(res, 404, "Membro do agregado não encontrado.");
        }

        const membro = documento.data();

        if (
            membro.moradorUid !== req.uid ||
            membro.apartamento !== req.apartamentoMorador
        ) {
            return erro(res, 403, "Não tens autorização para remover este registo.");
        }

        await referencia.delete();

        return res.json({
            sucesso: true,
            mensagem: "Membro removido do agregado familiar."
        });
    } catch (erroInterno) {
        console.error("Erro ao remover membro do agregado:", erroInterno);
        return erro(res, 500, "Não foi possível remover o membro.");
    }
});

module.exports = router;
