
const crypto = require("crypto");
const readline = require("readline/promises");
const { stdin, stdout } = require("process");

const { initializeApp, cert, getApps, deleteApp } =
    require("firebase-admin/app");

const { getAuth } = require("firebase-admin/auth");

const {
    getFirestore,
    FieldValue
} = require("firebase-admin/firestore");

const serviceAccount = require("./serviceAccountKey.json");

const app = initializeApp({
    credential: cert(serviceAccount)
});

const auth = getAuth(app);
const db = getFirestore(app);

const rl = readline.createInterface({ input: stdin, output: stdout });

function gerarEmail(apartamento) {
    return `apto-${apartamento.toLowerCase()}@condoq18.local`;
}

function gerarPasswordTemporaria() {
    return crypto.randomBytes(18).toString("base64url") + "A9!";
}

async function criarMorador() {
    console.log("\n==================================");
    console.log(" CONDOMÍNIO Q18 - NOVO MORADOR");
    console.log("==================================\n");

    const apartamento = (
        await rl.question("Apartamento (ex.: Q18A1): ")
    ).trim().toUpperCase();

    const numero = Number(apartamento.replace("Q18A", ""));

    if (
        !/^Q18A\d+$/.test(apartamento) ||
        numero < 1 ||
        numero > 104
    ) {
        throw new Error("Apartamento inválido. Usa Q18A1 até Q18A104.");
    }

    const nome = (
        await rl.question("Nome completo do morador: ")
    ).trim();

    if (nome.length < 3) {
        throw new Error("Introduz um nome válido.");
    }

    const apartamentoRef = db.collection("apartamentos").doc(apartamento);
    const utilizadorRef = db.collection("utilizadores");

    const apartamentoDoc = await apartamentoRef.get();

    if (!apartamentoDoc.exists) {
        throw new Error("Este apartamento não existe no Firestore.");
    }

    if (apartamentoDoc.data().moradorUid) {
        throw new Error("Este apartamento já tem um morador associado.");
    }

    const email = gerarEmail(apartamento);
    const password = gerarPasswordTemporaria();

    try {
        await auth.getUserByEmail(email);
        throw new Error("Já existe uma conta de acesso para este apartamento.");
    } catch (error) {
        if (error.code !== "auth/user-not-found") {
            throw error;
        }
    }

    let user;

    try {
        user = await auth.createUser({
            email,
            password,
            displayName: nome,
            emailVerified: false,
            disabled: false
        });

        await auth.setCustomUserClaims(user.uid, {
            role: "resident",
            mustChangePassword: true
        });

        await db.runTransaction(async transaction => {
            const atual = await transaction.get(apartamentoRef);

            if (!atual.exists) {
                throw new Error("O apartamento deixou de existir.");
            }

            if (atual.data().moradorUid) {
                throw new Error("O apartamento já foi associado a outro morador.");
            }

            transaction.set(utilizadorRef.doc(user.uid), {
                nome,
                email,
                role: "resident",
                apartamento,
                ativo: true,
                deveAlterarPassword: true,
                criadoEm: FieldValue.serverTimestamp(),
                atualizadoEm: FieldValue.serverTimestamp()
            });

            transaction.update(apartamentoRef, {
                estado: "ocupado",
                moradorUid: user.uid,
                atualizadoEm: FieldValue.serverTimestamp()
            });
        });

        console.log("\n==================================");
        console.log(" MORADOR REGISTADO COM SUCESSO");
        console.log("==================================");
        console.log("Nome:", nome);
        console.log("Apartamento:", apartamento);
        console.log("Identificador de acesso:", apartamento);
        console.log("E-mail interno:", email);
        console.log("Palavra-passe temporária:", password);
        console.log("Alteração obrigatória no primeiro acesso.");
        console.log("==================================\n");

    } catch (error) {
        if (user) {
            await auth.deleteUser(user.uid).catch(() => {});
        }

        throw error;
    }
}

criarMorador()
    .catch(error => {
        console.error("\nERRO:", error.message);
        process.exitCode = 1;
    })
    .finally(async () => {
        rl.close();

        for (const instance of getApps()) {
            await deleteApp(instance);
        }
    });
