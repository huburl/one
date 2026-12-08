// Purge des éléments créés SANS compte dans huburl/one et huburl/paste (5 jours maximum).
// FICHIER PARTAGÉ : identique dans « one » et « paste ». Lancé par la GitHub Action
// .github/workflows/purge-anonymous.yml ; PURGE_KIND choisit ce qui est purgé :
//   one   → secrets/{id} sans propriétaire, + leurs liens courts links/{CODE} (origin == "one")
//   paste → pastes/{id} sans propriétaire (avec la sous-collection secrets), + leurs liens courts
// Dans les deux cas, les jetons de rattachement claims/{jeton} de ce type sont aussi supprimés.
//
// Un élément rattaché à un compte (ownerId renseigné) n'est JAMAIS touché par ce script.
//
// Variables d'environnement :
//   FIREBASE_SERVICE_ACCOUNT  clé JSON d'un compte de service (secret GitHub) — rôle minimal
//                             conseillé : « Cloud Datastore User » (roles/datastore.user)
//   PURGE_KIND                one | paste
//   ANON_RETENTION_DAYS       5 par défaut (= appSettings.anonymousRetentionDays)
//   DRY_RUN                   "true" : compte sans rien supprimer
import { initializeApp, cert } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";

const KIND = process.env.PURGE_KIND;
const DAYS = Number(process.env.ANON_RETENTION_DAYS || 5);
const DRY_RUN = String(process.env.DRY_RUN).toLowerCase() === "true";
const PAGE = 200;

if (!["one", "paste"].includes(KIND)) {
  console.error("PURGE_KIND doit valoir « one » ou « paste ».");
  process.exit(2);
}
if (!Number.isFinite(DAYS) || DAYS <= 0 || DAYS > 5) {
  console.error("ANON_RETENTION_DAYS doit être compris entre 0 (exclu) et 5.");
  process.exit(2);
}
if (!process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error("Secret FIREBASE_SERVICE_ACCOUNT manquant : voir README, section « Purge automatique ».");
  process.exit(2);
}

let serviceAccount;
try {
  serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
} catch {
  console.error("FIREBASE_SERVICE_ACCOUNT n'est pas un JSON valide.");
  process.exit(2);
}

initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id });
const db = getFirestore();
const cutoff = Timestamp.fromMillis(Date.now() - DAYS * 24 * 60 * 60 * 1000);

/**
 * Supprime, page par page, tous les documents renvoyés par `buildQuery` (avec leurs
 * sous-collections : secrets d'un paste, historique des clics d'un lien court).
 */
async function purge(label, buildQuery) {
  if (DRY_RUN) {
    const count = (await buildQuery().count().get()).data().count;
    console.log(`[simulation] ${label} : ${count} document(s) à supprimer`);
    return count;
  }
  let total = 0;
  for (;;) {
    const snap = await buildQuery().limit(PAGE).get();
    if (snap.empty) break;
    for (const d of snap.docs) await db.recursiveDelete(d.ref);
    total += snap.size;
    if (snap.size < PAGE) break;
  }
  console.log(`${label} : ${total} document(s) supprimé(s)`);
  return total;
}

const targetCollection = KIND === "one" ? "secrets" : "pastes";

console.log(`Purge « ${KIND} » : éléments sans compte créés avant le ${cutoff.toDate().toISOString()} (${DAYS} j)${DRY_RUN ? " — SIMULATION" : ""}`);

await purge(`${targetCollection} sans compte`, () => db.collection(targetCollection)
  .where("ownerId", "==", null)
  .where("createdAt", "<=", cutoff));

await purge(`liens courts « ${KIND} » sans compte`, () => db.collection("links")
  .where("origin", "==", KIND)
  .where("ownerId", "==", null)
  .where("createdAt", "<=", cutoff));

await purge(`jetons de rattachement « ${KIND} »`, () => db.collection("claims")
  .where("kind", "==", KIND)
  .where("createdAt", "<=", cutoff));

console.log("Terminé.");
