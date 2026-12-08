// Éléments créés SANS compte dans cet onglet, gardés dans le sessionStorage.
// FICHIER PARTAGÉ : identique dans « one » et « paste ».
//
// Le sessionStorage est propre à l'onglet et vidé à sa fermeture. Il ne contient JAMAIS de
// contenu ni de clé de déchiffrement : seulement l'identifiant, le code court, le jeton de
// rattachement et quelques informations d'affichage (étiquette, dates).

const key = (kind) => `huburl:${kind}:pending`;

function read(kind) {
  try {
    const list = JSON.parse(sessionStorage.getItem(key(kind)) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function write(kind, list) {
  try {
    if (list.length) sessionStorage.setItem(key(kind), JSON.stringify(list));
    else sessionStorage.removeItem(key(kind));
  } catch {
    // Stockage indisponible (navigation privée stricte) : sans conséquence pour la création.
  }
  listeners.forEach((fn) => fn(kind));
}

const listeners = new Set();
export function onPendingChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Éléments non expirés (les autres sont retirés au passage). */
export function pendingItems(kind) {
  const now = Date.now();
  const list = read(kind);
  const live = list.filter((x) => !x.purgeAt || x.purgeAt > now);
  if (live.length !== list.length) write(kind, live);
  return live.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function addPending(kind, item) {
  write(kind, [item, ...read(kind).filter((x) => x.id !== item.id)]);
}

export function removePending(kind, id) {
  write(kind, read(kind).filter((x) => x.id !== id));
}
