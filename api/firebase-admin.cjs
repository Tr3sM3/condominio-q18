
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

function obterCredenciaisFirebase() {
    const credenciaisEnv = process.env.FIREBASE_SERVICE_ACCOUNT;

    if (credenciaisEnv) {
        try {
            return JSON.parse(credenciaisEnv);
        } catch (erro) {
            console.error(
                "FIREBASE_SERVICE_ACCOUNT não contém JSON válido."
            );

            throw new Error(
                "Configuração das credenciais Firebase inválida."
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
            "Credenciais Firebase não encontradas. " +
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

module.exports = {
    firebaseApp,
    auth,
    db,
    FieldValue,
    Timestamp
};
