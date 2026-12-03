import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

// Pega aquí el objeto firebaseConfig que te da la consola de Firebase (paso 2 de la guía)
const firebaseConfig = {
  apiKey: "AIzaSyB1PksTLo9Fkn0RFrkgqRfQQcSebvOyLkw",
  authDomain: "inventario-demo-858d7.firebaseapp.com",
  projectId: "inventario-demo-858d7",
  storageBucket: "inventario-demo-858d7.firebasestorage.app",
  messagingSenderId: "866032079299",
  appId: "1:866032079299:web:45b9d37ac596ef647bad76"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
