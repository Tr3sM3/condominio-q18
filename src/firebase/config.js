import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
    apiKey: "AIzaSyA2bra_fwn2Uyzr5f2ivwnkjPLqorqzbJo",
    authDomain: "condoq18.firebaseapp.com",
    projectId: "condoq18",
    storageBucket: "condoq18.firebasestorage.app",
    messagingSenderId: "928419305229",
    appId: "1:928419305229:web:8161be39c2bab52de00244",
    measurementId: "G-NYR5K00LN8"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);

console.log("Firebase inicializado!");
console.log("Projecto:", app.options.projectId);
console.log("API Key carregada:", Boolean(app.options.apiKey));

export default app;
