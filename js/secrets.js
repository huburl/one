// Accès Firestore pour les mots de passe (secrets) à usage unique.
//
// secrets/{id}      document PUBLIC, mais totalement chiffré (voir crypto.js) : ciphertext,
//                   iv, indicateur hasPassphrase, date d'expiration. La clé de déchiffrement
//                   n'y figure jamais (elle vit dans le fragment de l'URL).
// secretMeta/{id}   document PRIVÉ du créateur (s'il était connecté) : une étiquette facultative
//                   et le suivi de statut (créé, lu, révoqué). Ne contient jamais le secret.
import {
  collection, doc, getDoc, setDoc, deleteDoc, onSnapshot, query, where,
  serverTimestamp, Timestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase.js";
import { randomId } from "./utils.js";
import { encryptText, decryptText } from "./crypto.js";

const secretRef = (id) => doc(db, "secrets", id);
const metaRef = (id) => doc(db, "secretMeta", id);

/**
 * Chiffre et enregistre un secret. `uid` facultatif : si fourni, une entrée de suivi privée est
 * créée (visible dans le tableau de bord). Renvoie { id, keyFragment } nécessaires pour
 * construire le lien `?s=ID#k=CLÉ` ; ni l'un ni l'autre ne peut reconstruire le secret seul.
 */
export async function createSecret({ plaintext, passphrase = "", expiryMs = null, label = "", uid = null }) {
  const id = randomId(22);
  const { keyFragment, iv, ciphertext } = await encryptText(plaintext, passphrase);
  const now = Date.now();
  const expiresAt = expiryMs ? Timestamp.fromDate(new Date(now + expiryMs)) : null;
  // Filet de sécurité : purge automatique au plus tard 90 jours après création, même sans
  // expiration choisie, pour qu'un secret oublié ne reste pas indéfiniment (voir README, TTL).
  const purgeAt = Timestamp.fromDate(new Date(now + (expiryMs || 90 * 24 * 60 * 60 * 1000) + 24 * 60 * 60 * 1000));

  await setDoc(secretRef(id), {
    ownerId: uid,
    ciphertext,
    iv,
    hasPassphrase: Boolean(passphrase),
    expiresAt,
    purgeAt,
    createdAt: serverTimestamp(),
  });

  if (uid) {
    await setDoc(metaRef(id), {
      ownerId: uid,
      label: String(label || "").slice(0, 120),
      hasPassphrase: Boolean(passphrase),
      expiresAt,
      burnedAt: null,
      createdAt: serverTimestamp(),
    });
  }

  return { id, keyFragment };
}

/**
 * Récupère le contenu chiffré d'un secret pour tentative de déchiffrement locale. Ne détruit
 * rien : un mot de passe erroné ne doit jamais brûler le secret pour la bonne personne.
 * Lève une erreur si le secret est introuvable, expiré ou déjà lu.
 */
export async function fetchSecret(id) {
  const snap = await getDoc(secretRef(id));
  if (!snap.exists()) throw Object.assign(new Error("gone"), { code: "gone" });
  return snap.data();
}

/** Déchiffre localement (peut être rappelé plusieurs fois si le mot de passe est refusé). */
export function openSecret(data, keyFragment, passphrase = "") {
  return decryptText(data, keyFragment, passphrase);
}

/**
 * Détruit définitivement le secret après une lecture réussie. Best-effort sur la métadonnée du
 * créateur (si elle existe) : son absence ou un refus ne doit jamais bloquer la destruction.
 */
export async function burnSecret(id) {
  await deleteDoc(secretRef(id));
  try {
    const m = await getDoc(metaRef(id));
    if (m.exists() && !m.data().burnedAt) {
      await setDoc(metaRef(id), { ...m.data(), burnedAt: serverTimestamp() }, { merge: true });
    }
  } catch {
    // Pas de trace de suivi (créé anonymement) ou règle refusée : sans conséquence.
  }
}

/** Écoute en temps réel les secrets créés par un compte (sans contenu, jamais déchiffrable ici). */
export function watchMySecrets(uid, callback, onError) {
  return onSnapshot(query(collection(db, "secretMeta"), where("ownerId", "==", uid)), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    list.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
    callback(list);
  }, onError);
}

export function secretStatus(m) {
  if (m.burnedAt) return { key: "read", label: "Lu" };
  const exp = m.expiresAt?.toDate ? m.expiresAt.toDate() : m.expiresAt;
  if (exp && exp.getTime() <= Date.now()) return { key: "expired", label: "Expiré" };
  return { key: "pending", label: "En attente de lecture" };
}

/** Révoque un secret non encore lu : supprime le document public et la métadonnée. */
export async function revokeSecret(id) {
  await deleteDoc(secretRef(id)).catch((err) => {
    if (err.code !== "permission-denied" && err.code !== "not-found") throw err;
  });
  await deleteDoc(metaRef(id));
}
