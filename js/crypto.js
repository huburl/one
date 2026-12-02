// Chiffrement de bout en bout (zero-knowledge) des secrets à usage unique.
//
// La clé de 32 octets est générée dans le navigateur et ne voyage que dans le FRAGMENT de l'URL
// (après le « # »), qui n'est jamais envoyé au serveur ni à Firestore, ni écrit dans les journaux
// d'accès. Sans ce fragment, personne — y compris l'opérateur du projet Firebase — ne peut lire
// le contenu. Si un mot de passe est ajouté, il sert de second facteur dérivé par PBKDF2 : il
// faut alors connaître À LA FOIS le lien ET le mot de passe pour déchiffrer.
const PBKDF2_ITERATIONS = 150_000;

function toB64Url(bytes) {
  let s = btoa(String.fromCharCode(...bytes));
  return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64Url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
function toB64(bytes) {
  return btoa(String.fromCharCode(...bytes));
}
function fromB64(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function deriveKey(keyMaterial, passphrase, usages) {
  if (!passphrase) {
    return crypto.subtle.importKey("raw", keyMaterial, "AES-GCM", false, usages);
  }
  const base = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: keyMaterial, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, usages,
  );
}

/**
 * Chiffre `plaintext`. Renvoie { keyFragment, iv, ciphertext } : `keyFragment` (base64url) est
 * à placer dans le fragment de l'URL partagée, jamais dans Firestore.
 */
export async function encryptText(plaintext, passphrase = "") {
  const keyMaterial = crypto.getRandomValues(new Uint8Array(32));
  const key = await deriveKey(keyMaterial, passphrase, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = new TextEncoder().encode(plaintext);
  const buf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
  return {
    keyFragment: toB64Url(keyMaterial),
    iv: toB64(iv),
    ciphertext: toB64(new Uint8Array(buf)),
  };
}

/**
 * Déchiffre un secret. Lève une erreur (sans distinction volontaire) si le fragment ou le mot
 * de passe est incorrect : l'authentification du chiffrement (GCM) échoue dans les deux cas.
 */
export async function decryptText({ ciphertext, iv }, keyFragment, passphrase = "") {
  const keyMaterial = fromB64Url(keyFragment);
  const key = await deriveKey(keyMaterial, passphrase, ["decrypt"]);
  const buf = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromB64(iv) }, key, fromB64(ciphertext),
  );
  return new TextDecoder().decode(buf);
}
