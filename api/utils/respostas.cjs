function respostaErro(res, status, mensagem) {
    return res.status(status).json({
        sucesso: false,
        erro: mensagem
    });
}

function erroConhecido(res, erro, mapa, mensagemPadrao) {
    console.error("Erro na API:", erro);

    const mensagem = mapa[erro.code] || mensagemPadrao;

    return respostaErro(
        res,
        mapa[erro.code] ? 400 : 500,
        mensagem
    );
}

module.exports = {
    respostaErro,
    erroConhecido
};