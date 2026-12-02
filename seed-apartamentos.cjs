
const { initializeApp, cert, getApps, deleteApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const serviceAccount = require("./serviceAccountKey.json");

const app = initializeApp({
    credential: cert(serviceAccount)
});

const db = getFirestore(app);

async function criarApartamentos() {
    const referencias = [];

    for (let i = 1; i <= 104; i++) {
        const numero = `Q18A${i}`;

        referencias.push({
            numero,
            referencia: db.collection("apartamentos").doc(numero)
        });
    }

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
    console.log("Apartamentos previstos: 104");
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
