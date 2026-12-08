const multer = require("multer");

const {
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand
} = require("@aws-sdk/client-s3");

const {
    r2,
    R2_BUCKET_NAME
} = require("../firebase-admin.cjs");

const {
    respostaErro
} = require("./respostas.cjs");

const TIPOS_PERMITIDOS = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp"
};

const upload = multer({
    storage: multer.memoryStorage(),

    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1
    },

    fileFilter: (req, file, callback) => {
        if (!TIPOS_PERMITIDOS[file.mimetype]) {
            return callback(
                new Error("FORMATO_COMPROVATIVO_INVALIDO")
            );
        }

        callback(null, true);
    }
});

function receberComprovativo(req, res, next) {
    upload.single("comprovativo")(req, res, (erro) => {
        if (!erro) {
            return next();
        }

        if (erro.code === "LIMIT_FILE_SIZE") {
            return respostaErro(
                res,
                413,
                "O comprovativo não pode ultrapassar 5 MB."
            );
        }

        if (erro.message === "FORMATO_COMPROVATIVO_INVALIDO") {
            return respostaErro(
                res,
                400,
                "Formato inválido. Envia PDF, JPG, PNG ou WebP."
            );
        }

        return respostaErro(
            res,
            400,
            "Não foi possível receber o comprovativo."
        );
    });
}

function validarConteudoComprovativo(file) {
    if (!file || !Buffer.isBuffer(file.buffer)) {
        return false;
    }

    const buffer = file.buffer;

    if (file.mimetype === "application/pdf") {
        return buffer.subarray(0, 5).toString() === "%PDF-";
    }

    if (file.mimetype === "image/jpeg") {
        return (
            buffer.length >= 3 &&
            buffer[0] === 0xFF &&
            buffer[1] === 0xD8 &&
            buffer[2] === 0xFF
        );
    }

    if (file.mimetype === "image/png") {
        return buffer.subarray(0, 8).equals(
            Buffer.from([
                0x89, 0x50, 0x4E, 0x47,
                0x0D, 0x0A, 0x1A, 0x0A
            ])
        );
    }

    if (file.mimetype === "image/webp") {
        return (
            buffer.subarray(0, 4).toString() === "RIFF" &&
            buffer.subarray(8, 12).toString() === "WEBP"
        );
    }

    return false;
}

function obterExtensaoComprovativo(file) {
    return TIPOS_PERMITIDOS[file.mimetype] || null;
}

async function guardarNoR2(file, key) {
    if (!r2) {
        throw new Error("R2_NAO_CONFIGURADO");
    }

    return r2.send(
        new PutObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: key,
            Body: file.buffer,
            ContentLength: file.size,
            ContentType: file.mimetype,
            CacheControl: "private, no-store"
        })
    );
}

async function obterDoR2(key) {
    if (!r2) {
        throw new Error("R2_NAO_CONFIGURADO");
    }

    return r2.send(
        new GetObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: key
        })
    );
}

async function apagarDoR2(key) {
    if (!r2) {
        throw new Error("R2_NAO_CONFIGURADO");
    }

    return r2.send(
        new DeleteObjectCommand({
            Bucket: R2_BUCKET_NAME,
            Key: key
        })
    );
}

module.exports = {
    receberComprovativo,
    validarConteudoComprovativo,
    obterExtensaoComprovativo,
    guardarNoR2,
    obterDoR2,
    apagarDoR2
};
