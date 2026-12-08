const path = require("path");

const {
    initializeApp,
    cert,
    getApps
} = require("firebase-admin/app");

const { getAuth } = require("firebase-admin/auth");

const {
    getFirestore,
    FieldValue,
    Timestamp
} = require("firebase-admin/firestore");

const { S3Client } = require("@aws-sdk/client-s3");

function obterCredenciaisFirebase() {
    const credenciaisEnv = process.env.FIREBASE_SERVICE_ACCOUNT;

    if (credenciaisEnv) {
        try {
            return JSON.parse(credenciaisEnv);
        } catch (erro) {
            console.error(
                "FIREBASE_SERVICE_ACCOUNT nao contem JSON valido."
            );

            throw new Error(
                "Configuracao das credenciais Firebase invalida."
            );
        }
    }

    const ficheiroLocal = path.join(
        __dirname,
        "..",
        "serviceAccountKey.json"
    );

    try {
        return require(ficheiroLocal);
    } catch (erro) {
        throw new Error(
            "Credenciais Firebase nao encontradas. " +
            "Define FIREBASE_SERVICE_ACCOUNT ou disponibiliza serviceAccountKey.json."
        );
    }
}

const serviceAccount = obterCredenciaisFirebase();

const firebaseApp = getApps().length
    ? getApps()[0]
    : initializeApp({
        credential: cert(serviceAccount)
    });

const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);

// Cloudflare R2
const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET_NAME =
    process.env.R2_BUCKET_NAME || "condominio-q18-comprovativos";

// Diagnostico seguro R2: apenas informa se as variaveis existem.
console.log("[R2 DIAGNOSTICO]", {
    accountId: Boolean(process.env.R2_ACCOUNT_ID),
    accessKeyId: Boolean(process.env.R2_ACCESS_KEY_ID),
    secretAccessKey: Boolean(process.env.R2_SECRET_ACCESS_KEY),
    bucketName: Boolean(process.env.R2_BUCKET_NAME)
});
const r2Configurado = Boolean(
    R2_ACCOUNT_ID &&
    R2_ACCESS_KEY_ID &&
    R2_SECRET_ACCESS_KEY
);

const r2 = r2Configurado
    ? new S3Client({
        region: "auto",
        endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
        credentials: {
            accessKeyId: R2_ACCESS_KEY_ID,
            secretAccessKey: R2_SECRET_ACCESS_KEY
        }
    })
    : null;

if (!r2Configurado) {
    console.warn(
        "Cloudflare R2 nao configurado. Verifica as variaveis de ambiente."
    );
}

module.exports = {
    firebaseApp,
    auth,
    db,
    FieldValue,
    Timestamp,
    r2,
    R2_BUCKET_NAME
};
