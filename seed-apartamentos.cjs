
const { initializeApp, cert, getApps, deleteApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const serviceAccount = require("./serviceAccountKey.json");

const app = initializeApp({
    credential: cert(serviceAccount)
});

const db = getFirestore(app);

// 44 apartamentos existentes no Condomínio Q18
const APARTAMENTOS_Q18 = [
    "01", "02", "03", "04",
    "11", "12", "13", "14",
    "21", "22", "23", "24",
    "31", "32", "33", "34",
    "41", "42", "43", "44",
    "51", "52", "53", "54",
    "61", "62", "63", "64",
    "71", "72", "73", "74",
    "81", "82", "83", "84",
    "91", "92", "93", "94",
    "101", "102", "103", "104"
];

async function criarApartamentos() {
    const referencias = APARTAMENTOS_Q18.map(numero => {
        const identificador = `Q18A${numero}`;

        return {
            numero: identificador,
            referencia: db.collection("apartamentos").doc(identificador)
        };
    });

    const documentos = await db.getAll(
        ...referencias.map(item => item.referencia)
    );

    const batch = db.batch();

    let criados = 0;
    let existentes = 0;

    for (let i = 0; i < referencias.length; i++) {
        const apartamento = referencias[i];
        const documento = documentos[i];

        if (documento.exists) {
            existentes++;
            continue;
        }

        batch.create(apartamento.referencia, {
            numero: apartamento.numero,
            estado: "disponivel",
            moradorUid: null,
            criadoEm: FieldValue.serverTimestamp(),
            atualizadoEm: FieldValue.serverTimestamp()
        });

        criados++;
    }

    if (criados > 0) {
        await batch.commit();
    }

    console.log("--------------------------------");
    console.log("CONDOMÍNIO Q18");
    console.log("--------------------------------");
    console.log("Apartamentos previstos:", APARTAMENTOS_Q18.length);
    console.log("Novos apartamentos:", criados);
    console.log("Já existentes:", existentes);
    console.log("Operação concluída!");
    console.log("--------------------------------");
}

criarApartamentos()
    .catch(error => {
        console.error("Erro ao criar apartamentos:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        const apps = getApps();

        for (const app of apps) {
            await deleteApp(app);
        }
    });
