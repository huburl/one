// Liens courts (lecteur « - ») et mode sans compte, communs à « one » et « paste ».
// FICHIER PARTAGÉ : identique dans « one » et « paste ».
//
// Chaque secret / paste reçoit un lien court  https://huburl.github.io/-/CODE  géré comme ceux de
// « manage » : document public links/{CODE} (lu par le lecteur) et, si l'auteur est connecté,
// fiche privée linkMeta/{CODE} — le lien apparaît alors aussi dans « manage » (tag one / paste).
//
// Pour « one », la clé de déchiffrement N'EST JAMAIS stockée dans le lien court : elle reste
// dans le fragment (#k=…) du lien partagé, que le lecteur recopie au moment de la redirection.
//
// Sans compte : l'élément, son lien court et un jeton de rattachement (claims/{jeton}) sont créés
// ensemble, avec une expiration d'au plus 5 jours. Le jeton est gardé dans le sessionStorage ;
// à la connexion, claimItem() rattache l'élément et son lien court au compte.
import {
  doc, getDoc, Timestamp, serverTimestamp,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { db } from "./firebase.js";
import { appSettings } from "./firebase-config.js";
import { randomId } from "./utils.js";

const DAY = 24 * 60 * 60 * 1000;
export const ANON_DAYS = appSettings.anonymousRetentionDays || 5;
export const ANON_MS = ANON_DAYS * DAY;

// Alphabet sans caractères ambigus (0/O, 1/l/I), comme dans « manage »
const ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RESERVED = new Set([
  "index", "go", "bio", "css", "js", "icons", "api", "app", "admin", "login",
  "logout", "404", "manifest", "favicon", "robots", "sitemap", "static", "assets", "embed",
]);

export const linkRef = (code) => doc(db, "links", code);
export const linkMetaRef = (code) => doc(db, "linkMeta", code);
export const claimRef = (token) => doc(db, "claims", token);

export function readerBase() {
  return String(appSettings.readerUrl || appSettings.shortBaseUrl || "").replace(/\/+$/, "");
}

/** Adresse courte publique (le fragment éventuel, ex. « #k=… », est ajouté par l'appelant). */
export function shortUrl(code) {
  return `${readerBase()}/${code}`;
}

function randomCode() {
  const len = Math.max(5, Math.min(10, Number(appSettings.codeLength) || 6));
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/** Tire un code court libre (le document links/{code} n'existe pas encore). */
export async function freeShortCode() {
  for (let i = 0; i < 8; i++) {
    const code = randomCode();
    if (RESERVED.has(code.toLowerCase())) continue;
    try {
      const snap = await getDoc(linkRef(code));
      if (!snap.exists()) return code;
    } catch (err) {
      // Lien d'un autre compte, désactivé ou expiré : il existe, donc indisponible
      if (err.code !== "permission-denied") throw err;
    }
  }
  throw new Error("Impossible de trouver un code court libre, réessayez.");
}

/** Jeton de rattachement (40 caractères aléatoires) : seule preuve de création sans compte. */
export function newClaimToken() {
  return randomId(40);
}

/**
 * Calcule expiration et purge. Sans compte, l'expiration est plafonnée à ANON_DAYS jours et la
 * purge (TTL Firestore) tombe au même moment.
 */
export function lifetime({ expiryMs = null, anonymous = false, fallbackPurgeMs }) {
  const now = Date.now();
  if (anonymous) {
    const ms = Math.min(expiryMs || ANON_MS, ANON_MS);
    return {
      expiresAt: Timestamp.fromDate(new Date(now + ms)),
      purgeAt: Timestamp.fromDate(new Date(now + ANON_MS)),
    };
  }
  return {
    expiresAt: expiryMs ? Timestamp.fromDate(new Date(now + expiryMs)) : null,
    purgeAt: Timestamp.fromDate(new Date(now + (expiryMs || fallbackPurgeMs) + DAY)),
  };
}

/** Document public links/{code} d'un lien court généré par « one » ou « paste ». */
export function shortLinkDoc({ origin, destination, uid, expiresAt, purgeAt }) {
  return {
    ownerId: uid || null,
    origin,
    mode: "url",
    destination,
    bioId: null,
    protected: false,
    interstitial: false,
    interstitialText: "",
    expiresAt,
    maxClicks: null,
    active: true,
    collect: { device: false, geo: false, ip: false, gps: false },
    clickCount: 0,
    scanCount: 0,
    lastClickAt: null,
    // Sans compte : date d'effacement automatique (TTL facultative, voir README)
    ...(uid ? {} : { purgeAt }),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/** Fiche privée linkMeta/{code} : le lien apparaît dans « manage », rangé par tag. */
export function shortLinkMetaDoc({ origin, destination, uid, title, createdAt = null }) {
  return {
    ownerId: uid,
    title: String(title || (origin === "one" ? "Secret à usage unique" : "Paste")).slice(0, 120),
    notes: origin === "one"
      ? "Créé avec huburl/one. Le lien partagé contient en plus la clé de déchiffrement (#k=…), jamais enregistrée."
      : "Créé avec huburl/paste.",
    folderId: null,
    tags: [origin],
    destination,
    bioId: null,
    secretId: null,
    qr: null,
    createdAt: createdAt || serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

/** Document claims/{jeton} créé avec l'élément sans compte. */
export function claimDoc({ kind, targetId, linkCode }) {
  return {
    kind,
    targetId,
    linkCode: linkCode || null,
    createdAt: serverTimestamp(),
    purgeAt: Timestamp.fromDate(new Date(Date.now() + ANON_MS)),
  };
}

/**
 * Ajoute à une écriture groupée le rattachement du lien court `linkCode` (s'il existe encore et
 * n'a pas été rattaché) et sa fiche linkMeta. Renvoie true si le lien a été ajouté.
 */
export async function addLinkClaim(batch, { uid, linkCode, token, origin, destination, title, createdAt }) {
  if (!linkCode) return false;
  let snap;
  try {
    snap = await getDoc(linkRef(linkCode));
  } catch {
    return false; // expiré ou déjà rattaché à un autre compte
  }
  if (!snap.exists() || snap.data().ownerId) return false;
  batch.update(linkRef(linkCode), { ownerId: uid, claimToken: token });
  batch.set(linkMetaRef(linkCode), shortLinkMetaDoc({ origin, destination, uid, title, createdAt }));
  return true;
}
