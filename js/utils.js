// Fonctions utilitaires partagées entre huburl/one et huburl/paste.
// FICHIER PARTAGÉ : il doit être identique dans les deux dépôts.

export function randomId(len = 22) {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Identifiant du document « secret » d'un paste protégé par mot de passe. */
export function pasteSecretIdFor(id, password) {
  return sha256Hex(`huburl-paste|${id}|${password}`);
}

export function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

export function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v.toDate === "function") return v.toDate();
  if (typeof v.seconds === "number") return new Date(v.seconds * 1000);
  const d = new Date(v);
  return isNaN(d) ? null : d;
}

const dtf = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeStyle: "short" });
export const formatDateTime = (v) => (toDate(v) ? dtf.format(toDate(v)) : "—");

export function relativeTime(v) {
  const d = toDate(v);
  if (!d) return "jamais";
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat("fr", { numeric: "auto" });
  if (Math.abs(s) < 60) return "à l’instant";
  if (Math.abs(s) < 3600) return rtf.format(-Math.round(s / 60), "minute");
  if (Math.abs(s) < 86400) return rtf.format(-Math.round(s / 3600), "hour");
  if (Math.abs(s) < 2592000) return rtf.format(-Math.round(s / 86400), "day");
  return dtf.format(d);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}

let toastTimer;
export function toast(message, kind = "info") {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.dataset.kind = kind;
  requestAnimationFrame(() => el.classList.add("show"));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), kind === "error" ? 5000 : 2800);
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** Durées d'expiration proposées à la création (en millisecondes), null = jamais. */
export const EXPIRY_CHOICES = [
  { value: "10m", ms: 10 * 60 * 1000, label: "10 minutes" },
  { value: "1h", ms: 60 * 60 * 1000, label: "1 heure" },
  { value: "1d", ms: 24 * 60 * 60 * 1000, label: "1 jour" },
  { value: "7d", ms: 7 * 24 * 60 * 60 * 1000, label: "7 jours" },
  { value: "30d", ms: 30 * 24 * 60 * 60 * 1000, label: "30 jours" },
];
