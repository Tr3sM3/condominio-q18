
const crypto = require("crypto");

const { initializeApp, cert, getApps, deleteApp } =
    require("firebase-admin/app");

const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } =
    require("firebase-admin/firestore");

const serviceAccount = require("./serviceAccountKey.json");

const app = initializeApp({
    credential: cert(serviceAccount)
});

const auth = getAuth(app);
const db = getFirestore(app);

// Adiciona aqui os Super Administradores que pretendes criar.
const SUPER_ADMINS = [
    {
        nome: "Super Administrador Principal",
        email: "edsonmackebei@hotmail.com"
    },
 
];

async function criarSuperAdmin(dados) {
    const email = dados.email.trim().toLowerCase();

    if (!email || !email.includes("@")) {
        throw new Error(`E-mail inválido: ${email}`);
    }

    // Verificar se a conta já existe.
    try {
        await auth.getUserByEmail(email);

        console.log(`Já existe uma conta para ${email}. Ignorada.`);
        return;
    } catch (error) {
        if (error.code !== "auth/user-not-found") {
            throw error;
        }
    }

    const password =
        crypto.randomBytes(24).toString("base64url") + "A9!";

    let user = null;

    try {
        user = await auth.createUser({
            email,
            password,
            displayName: dados.nome,
            emailVerified: false,
            disabled: false
        });

        // Permissões de Super Administrador.
        await auth.setCustomUserClaims(user.uid, {
            role: "super_admin",
            mustChangePassword: true
        });

        // Perfil no Firestore.
        await db.collection("utilizadores").doc(user.uid).set({
            nome: dados.nome,
            email,
            role: "super_admin",
            ativo: true,
            deveAlterarPassword: true,
            apartamento: null,
            criadoEm: FieldValue.serverTimestamp(),
            atualizadoEm: FieldValue.serverTimestamp()
        });

        console.log("--------------------------------");
        console.log("SUPER ADMIN CRIADO");
        console.log("Nome:", dados.nome);
        console.log("E-mail:", email);
        console.log("UID:", user.uid);
        console.log("Palavra-passe temporária:", password);
        console.log("--------------------------------");

    } catch (error) {
        if (user) {
            try {
                await auth.deleteUser(user.uid);
                await db.collection("utilizadores")
                    .doc(user.uid)
                    .delete();
            } catch (cleanupError) {
                console.error(
                    "Falha na limpeza da conta:",
                    cleanupError.message
                );
            }
        }

        throw error;
    }
}

async function executar() {
    try {
        for (const admin of SUPER_ADMINS) {
            try {
                await criarSuperAdmin(admin);
            } catch (error) {
                console.error(
                    `Erro ao criar ${admin.email}:`,
                    error.message
                );
            }
        }
    } finally {
        for (const instance of getApps()) {
            await deleteApp(instance);
        }
    }
}

executar();
