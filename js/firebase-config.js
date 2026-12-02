// Configuration Firebase de URLHub — famille « huburl ».
// FICHIER PARTAGÉ : il doit rester identique dans les quatre dépôts (« manage », « - », « one », « paste »).
// Ces valeurs sont publiques par conception : la sécurité repose sur firestore.rules.
// Console Firebase → Paramètres du projet → Vos applications → SDK setup and configuration (Config).
export const firebaseConfig = {
  apiKey: "AIzaSyBDho2buqxiFTZI-UCXjB7CWJS0obniQyU",
  authDomain: "urlhub-f4ef0.firebaseapp.com",
  projectId: "urlhub-f4ef0",
  storageBucket: "urlhub-f4ef0.firebasestorage.app",
  messagingSenderId: "193468099188",
  appId: "1:193468099188:web:2772e8d637042098e5bf21",
};

// Réglages communs aux quatre applications.
export const appSettings = {
  // Adresses des quatre dépôts (sans « / » final), utilisées pour générer des liens d'une
  // application vers une autre (ex. le bouton « Gérer mes liens » dans le lecteur).
  managerUrl: "https://huburl.github.io/manage/",
  readerUrl: "https://huburl.github.io/-",
  oneUrl: "https://huburl.github.io/one",
  pasteUrl: "https://huburl.github.io/paste",
  // Durée de conservation par défaut avant purge automatique (jours), pour les éléments
  // jamais consultés (politique TTL Firestore, voir README).
  defaultRetentionDays: 30,
};
