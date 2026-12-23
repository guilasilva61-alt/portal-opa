// ============================================================================================
//  CONFIGURAÇÃO DA NUVEM (Firebase)
//  Cole aqui o bloco firebaseConfig do console do Firebase (Configurações do projeto › Seus apps › Web).
//  Com null (ou abrindo com ?local no endereço), o portal roda em MODO DE TESTE LOCAL: os dados ficam só neste navegador.
// ============================================================================================
export const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAk5afgK_6-Vzb4SPBGAph1fo8-_vSCqeU",
  authDomain: "portal-opa.firebaseapp.com",
  projectId: "portal-opa",
  storageBucket: "portal-opa.firebasestorage.app",
  messagingSenderId: "1053957972775",
  appId: "1:1053957972775:web:839cbae4008d4f152e3f02",
};

export const VERSAO_FIREBASE = "11.0.2";
export const modoLocal = () => !FIREBASE_CONFIG || new URLSearchParams(location.search).has("local");
