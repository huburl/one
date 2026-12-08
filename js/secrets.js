// Accès Firestore pour les mots de passe (secrets) à usage unique.
//
// secrets/{id}      document PUBLIC, mais totalement chiffré (voir crypto.js) : ciphertext,
//                   iv, indicateur hasPassphrase, date d'expiration. La clé de déchiffrement
//                   n'y figure jamais (elle vit dans le fragment de l'URL).
// secretMeta/{id}   document PRIVÉ du créateur connecté : étiquette, code court et suivi de
//                   statut (créé, lu, révoqué). Ne contient jamais le secret.
// links/{CODE}      lien court (lecteur « - ») vers  one/?s=ID  — SANS la clé, qui reste dans le
//                   fragment du lien partagé  -/CODE#k=CLÉ  (voir shortlinks.js).
// claims/{jeton}    sans compte uniquement : jeton de rattachement à un compte (5 jours max).
import {
  collection, doc, getDoc, deleteDoc, onSnapshot, query, where, writeBatch,
  serverTimestamp, Timestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase.js";
import { appSettings } from "./firebase-config.js";
import { randomId } from "./utils.js";
import { encryptText, decryptText } from "./crypto.js";
import {
  freeShortCode, shortUrl, newClaimToken, lifetime, shortLinkDoc, shortLinkMetaDoc, claimDoc,
  addLinkClaim, linkRef, linkMetaRef, claimRef,
} from "./shortlinks.js";

const secretRef = (id) => doc(db, "secrets", id);
const metaRef = (id) => doc(db, "secretMeta", id);

export function oneBase() {
  const base = appSettings.oneUrl || (location.origin + location.pathname.replace(/\/[^/]*$/, ""));
  return base.replace(/\/+$/, "");
}

/** Adresse longue (sans clé) : destination du lien court. */
const longUrl = (id) => `${oneBase()}/?s=${id}`;

/**
 * Chiffre et enregistre un secret, avec son lien court.
 * - connecté (`uid`) : fiche de suivi secretMeta + fiche linkMeta (visible dans « manage ») ;
 * - sans compte : expiration plafonnée à 5 jours et jeton de rattachement (claims/{jeton}).
 * Renvoie { id, code, url, pending } ; `url` = lien court + fragment #k=CLÉ, à partager.
 * `pending` (sans compte seulement) est à garder dans le sessionStorage (voir pending.js).
 */
export async function createSecret({ plaintext, passphrase = "", expiryMs = null, label = "", uid = null }) {
  const id = randomId(22);
  const code = await freeShortCode();
  const { keyFragment, iv, ciphertext } = await encryptText(plaintext, passphrase);
  const anonymous = !uid;
  // Filet de sécurité (connecté) : purge au plus tard 90 jours après création (TTL, voir README).
  const { expiresAt, purgeAt } = lifetime({ expiryMs, anonymous, fallbackPurgeMs: 90 * 24 * 60 * 60 * 1000 });
  const destination = longUrl(id);
  const cleanLabel = String(label || "").slice(0, 120);

  const batch = writeBatch(db);
  batch.set(secretRef(id), {
    ownerId: uid,
    ciphertext,
    iv,
    hasPassphrase: Boolean(passphrase),
    expiresAt,
    purgeAt,
    createdAt: serverTimestamp(),
  });
  batch.set(linkRef(code), shortLinkDoc({ origin: "one", destination, uid, expiresAt, purgeAt }));

  let pending = null;
  if (uid) {
    batch.set(metaRef(id), {
      ownerId: uid,
      label: cleanLabel,
      hasPassphrase: Boolean(passphrase),
      expiresAt,
      burnedAt: null,
      linkCode: code,
      createdAt: serverTimestamp(),
    });
    batch.set(linkMetaRef(code), shortLinkMetaDoc({ origin: "one", destination, uid, title: cleanLabel || "Secret à usage unique" }));
  } else {
    const token = newClaimToken();
    batch.set(claimRef(token), claimDoc({ kind: "one", targetId: id, linkCode: code }));
    pending = {
      id, linkCode: code, token, label: cleanLabel, hasPassphrase: Boolean(passphrase),
      createdAt: Date.now(), expiresAt: expiresAt.toMillis(), purgeAt: purgeAt.toMillis(),
    };
  }
  await batch.commit();

  return { id, code, url: `${shortUrl(code)}#k=${keyFragment}`, pending };
}

/**
 * Rattache au compte `uid` un secret créé sans compte dans cet onglet.
 * Renvoie "claimed", ou "gone" si le secret n'existe plus (lu, révoqué, expiré ou déjà rattaché).
 */
export async function claimSecret(uid, item) {
  let snap = null;
  try {
    snap = await getDoc(secretRef(item.id));
  } catch {
    snap = null; // expiré : plus lisible
  }
  if (!snap?.exists() || snap.data().ownerId) return "gone";

  const batch = writeBatch(db);
  batch.update(secretRef(item.id), { ownerId: uid, claimToken: item.token });
  const linked = await addLinkClaim(batch, {
    uid, linkCode: item.linkCode, token: item.token, origin: "one",
    destination: longUrl(item.id), title: item.label || "Secret à usage unique",
    createdAt: item.createdAt ? Timestamp.fromMillis(item.createdAt) : null,
  });
  batch.set(metaRef(item.id), {
    ownerId: uid,
    label: String(item.label || "").slice(0, 120),
    hasPassphrase: Boolean(item.hasPassphrase),
    expiresAt: snap.data().expiresAt || null,
    burnedAt: null,
    linkCode: linked ? item.linkCode : null,
    createdAt: item.createdAt ? Timestamp.fromMillis(item.createdAt) : serverTimestamp(),
  });
  batch.delete(claimRef(item.token));
  await batch.commit();
  return "claimed";
}

/** Le secret est-il encore lisible (ni lu, ni révoqué, ni expiré) ? */
export async function isSecretAlive(id) {
  try {
    return (await getDoc(secretRef(id))).exists();
  } catch {
    return false;
  }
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
    const batch = writeBatch(db);
    batch.update(metaRef(id), { burnedAt: serverTimestamp() });
    await batch.commit();
  } catch {
    // Pas de trace de suivi (créé sans compte) ou règle refusée : sans conséquence.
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
  const exp = m.expiresAt?.toDate ? m.expiresAt.toDate() : (m.expiresAt ? new Date(m.expiresAt) : null);
  if (exp && exp.getTime() <= Date.now()) return { key: "expired", label: "Expiré" };
  return { key: "pending", label: "En attente de lecture" };
}

/**
 * Révoque un secret (ou retire une entrée lue / expirée) : supprime le document public, la
 * fiche de suivi, puis le lien court et sa fiche (best-effort).
 */
export async function revokeSecret(id, linkCode = null) {
  await deleteDoc(secretRef(id)).catch((err) => {
    if (err.code !== "permission-denied" && err.code !== "not-found") throw err;
  });
  await deleteDoc(metaRef(id));
  if (linkCode) {
    await deleteDoc(linkRef(linkCode)).catch(() => {});
    await deleteDoc(linkMetaRef(linkCode)).catch(() => {});
  }
}

/** Sans compte : révoque un secret de cet onglet (le lien court s'éteindra avec la purge). */
export async function revokeAnonymousSecret(id) {
  await deleteDoc(secretRef(id)).catch((err) => {
    if (err.code !== "permission-denied" && err.code !== "not-found") throw err;
  });
}
