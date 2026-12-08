// huburl/one — mots de passe et secrets à usage unique (chiffrement de bout en bout).
import { watchAuth, logout } from "./auth.js";
import { openLoginDialog, closeLoginDialog } from "./login-dialog.js";
import { escapeHtml, formatDateTime, relativeTime, copyText, toast, EXPIRY_CHOICES } from "./utils.js";
import { ANON_MS, ANON_DAYS } from "./shortlinks.js";
import { pendingItems, addPending, removePending, onPendingChange } from "./pending.js";
import {
  createSecret, fetchSecret, openSecret, burnSecret, watchMySecrets, secretStatus, revokeSecret,
  claimSecret, isSecretAlive, revokeAnonymousSecret,
} from "./secrets.js";

const $ = (id) => document.getElementById(id);
const KIND = "one";

if ("serviceWorker" in navigator) {
  addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
}

// ------------------------------------------------------------------ démarrage / routage
const params = new URLSearchParams(location.search);
const secretId = params.get("s");
const keyFragment = new URLSearchParams(location.hash.replace(/^#/, "")).get("k");

let currentUser = null;
let unwatchSecrets = null;
let authResolved = false;

watchAuth(async (user) => {
  currentUser = user;
  if (user) closeLoginDialog();
  renderAuthUI();
  if (!secretId) {
    fillExpirySelect();
    if (user) {
      await claimPendingSecrets(user);
      watchDashboard(user.uid);
    } else {
      stopDashboard();
      renderAnonymousDashboard();
    }
  }
  if (!authResolved) {
    authResolved = true;
    $("boot").hidden = true;
    $("app").hidden = false;
  }
});

if (secretId) {
  $("seg-nav").hidden = true;
  $("view-create").hidden = true;
  renderReveal(secretId, keyFragment);
} else {
  initCreateForm();
  initTabs();
  onPendingChange((kind) => { if (kind === KIND && !currentUser) renderAnonymousDashboard(); });
}

// ------------------------------------------------------------------ en-tête / connexion
function renderAuthUI() {
  $("btn-login-top").hidden = !!currentUser;
  $("user").hidden = !currentUser;
  $("anon-hint").hidden = !!currentUser;
  $("dashboard-anon").hidden = !!currentUser;
  if (!secretId) $("seg-nav").hidden = false;
  if (currentUser) {
    $("user-photo").src = currentUser.photoURL || "";
    $("user-photo").hidden = !currentUser.photoURL;
    $("user-initial").textContent = currentUser.photoURL ? "" : (currentUser.displayName || currentUser.email || "?")[0].toUpperCase();
    $("user-name").textContent = currentUser.displayName || currentUser.email || "";
  }
}

$("btn-login-top").addEventListener("click", () => openLoginDialog());
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-login]")) openLoginDialog();
});
$("btn-user").addEventListener("click", () => {
  const open = $("user-menu").hidden;
  $("user-menu").hidden = !open;
  $("btn-user").setAttribute("aria-expanded", String(open));
});
document.addEventListener("click", (e) => {
  if (!$("user").contains(e.target)) { $("user-menu").hidden = true; $("btn-user").setAttribute("aria-expanded", "false"); }
});
$("btn-logout").addEventListener("click", async () => {
  await logout();
  location.href = ".";
});

function initTabs() {
  $("seg-nav").querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => showView(btn.dataset.view));
  });
}
function showView(view) {
  $("seg-nav").querySelectorAll("button").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.view === view)));
  $("view-create").hidden = view !== "create";
  $("view-result").hidden = true;
  $("view-dashboard").hidden = view !== "dashboard";
  if (view === "dashboard" && !currentUser) renderAnonymousDashboard();
}

// ------------------------------------------------------------------ rattachement à la connexion
async function claimPendingSecrets(user) {
  const items = pendingItems(KIND);
  if (!items.length) return;
  let claimed = 0, gone = 0;
  for (const item of items) {
    try {
      const res = await claimSecret(user.uid, item);
      removePending(KIND, item.id);
      if (res === "claimed") claimed++; else gone++;
    } catch (err) {
      console.error("Rattachement impossible", item.id, err);
    }
  }
  if (claimed) toast(`${claimed} secret${claimed > 1 ? "s" : ""} créé${claimed > 1 ? "s" : ""} sans compte ${claimed > 1 ? "ont été rattachés" : "a été rattaché"} à votre compte.`);
  else if (gone) toast("Les secrets créés sans compte avaient déjà été lus, révoqués ou avaient expiré.");
}

// ------------------------------------------------------------------ création
function expiryChoices() {
  if (currentUser) return EXPIRY_CHOICES;
  const list = EXPIRY_CHOICES.filter((c) => c.ms < ANON_MS);
  list.push({ value: "anon-max", ms: ANON_MS, label: `${ANON_DAYS} jours (maximum sans compte)` });
  return list;
}

function fillExpirySelect() {
  const sel = $("f-expiry");
  const previous = sel.value;
  const choices = expiryChoices();
  const preferred = choices.some((c) => c.value === previous) ? previous
    : (currentUser ? "7d" : "anon-max");
  sel.innerHTML = choices.map((c) => `<option value="${c.value}"${c.value === preferred ? " selected" : ""}>${c.label}</option>`).join("");
}

function initCreateForm() {
  fillExpirySelect();
  $("f-has-pass").addEventListener("change", (e) => { $("field-pass").hidden = !e.target.checked; });

  $("form-create").addEventListener("submit", async (e) => {
    e.preventDefault();
    const content = $("f-content").value;
    const passphrase = $("f-has-pass").checked ? $("f-pass").value : "";
    const expiry = expiryChoices().find((c) => c.value === $("f-expiry").value) || expiryChoices().at(-1);
    const label = $("f-label").value;
    const errEl = $("create-error");
    errEl.textContent = "";
    if (!content.trim()) return;
    if ($("f-has-pass").checked && !passphrase) {
      errEl.textContent = "Saisissez un mot de passe, ou décochez la case.";
      return;
    }
    const btn = $("btn-create");
    btn.disabled = true;
    try {
      const { url, pending } = await createSecret({
        plaintext: content,
        passphrase,
        expiryMs: expiry.ms,
        label,
        uid: currentUser?.uid || null,
      });
      if (pending) addPending(KIND, pending);
      $("result-url").value = url;
      $("result-anon").hidden = !pending;
      if (pending) $("result-anon-date").textContent = formatDateTime(new Date(pending.purgeAt));
      $("form-create").reset();
      fillExpirySelect();
      $("field-pass").hidden = true;
      $("view-create").hidden = true;
      $("view-result").hidden = false;
    } catch (err) {
      errEl.textContent = "Création impossible, réessayez. (" + (err.message || err.code || "erreur") + ")";
    } finally {
      btn.disabled = false;
    }
  });
}

$("btn-copy-url").addEventListener("click", async () => {
  if (await copyText($("result-url").value)) toast("Lien copié.");
});
$("btn-create-another").addEventListener("click", () => {
  $("result-url").value = "";
  $("view-result").hidden = true;
  $("view-create").hidden = false;
});

// ------------------------------------------------------------------ tableau de bord (connecté)
function watchDashboard(uid) {
  stopDashboard();
  unwatchSecrets = watchMySecrets(uid, renderDashboard, () => toast("Impossible de charger vos secrets.", "error"));
}
function stopDashboard() {
  if (unwatchSecrets) unwatchSecrets();
  unwatchSecrets = null;
}

function badgeFor(status) {
  const kind = { pending: "", read: "ok", expired: "warn", gone: "warn", checking: "" }[status.key] || "";
  return `<span class="badge ${kind}">${escapeHtml(status.label)}</span>`;
}

function rowHtml(m, status, actions) {
  return `<li class="item-row" data-id="${escapeHtml(m.id)}">
      <div class="item-top">
        <span class="item-title">${escapeHtml(m.label) || "<em>Sans étiquette</em>"}</span>
        ${badgeFor(status)}
        ${m.hasPassphrase ? '<span class="badge">Mot de passe</span>' : ""}
        <div class="item-actions">${actions}</div>
      </div>
      <div class="item-meta">
        ${m.linkCode ? `<span class="short-code">/-/${escapeHtml(m.linkCode)}</span>` : ""}
        <span>Créé ${relativeTime(m.createdAt)}</span>
        ${m.expiresAt ? `<span>Expire le ${formatDateTime(m.expiresAt)}</span>` : "<span>Pas d’expiration</span>"}
      </div>
    </li>`;
}

function renderDashboard(list) {
  const ul = $("secret-list");
  $("dashboard-empty").hidden = list.length > 0;
  ul.innerHTML = list.map((m) => {
    const status = secretStatus(m);
    const actions = status.key === "pending"
      ? `<button class="btn btn-sm btn-danger-ghost" data-action="revoke">Révoquer</button>`
      : `<button class="btn btn-sm btn-danger-ghost" data-action="forget">Oublier</button>`;
    return rowHtml(m, status, actions);
  }).join("");

  ul.querySelectorAll("button[data-action]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest(".item-row").dataset.id;
      const m = list.find((x) => x.id === id);
      const action = btn.dataset.action;
      if (action === "revoke" && !confirm("Révoquer ce secret ? Le lien déjà envoyé ne fonctionnera plus.")) return;
      if (action === "forget" && !confirm("Retirer cette entrée de votre tableau de bord ?")) return;
      btn.disabled = true;
      try {
        await revokeSecret(id, m?.linkCode || null);
      } catch {
        toast("Action impossible.", "error");
        btn.disabled = false;
      }
    });
  });
}

// ------------------------------------------------------------------ tableau de bord (sans compte)
let anonRender = 0;
async function renderAnonymousDashboard() {
  if (currentUser || secretId) return;
  const ticket = ++anonRender;
  const items = pendingItems(KIND);
  const ul = $("secret-list");
  $("dashboard-empty").hidden = items.length > 0;
  const draw = (alive) => {
    ul.innerHTML = items.map((m) => {
      const known = alive.has(m.id);
      const status = !known ? { key: "checking", label: "Vérification…" }
        : alive.get(m.id) ? { key: "pending", label: "En attente de lecture" }
          : { key: "gone", label: "Lu, révoqué ou expiré" };
      const actions = (status.key === "pending"
        ? `<button class="btn btn-sm btn-danger-ghost" data-action="revoke">Révoquer</button>` : "")
        + `<button class="btn btn-sm" data-action="forget">Oublier</button>`;
      return rowHtml(m, status, actions);
    }).join("");
    ul.querySelectorAll("button[data-action]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.closest(".item-row").dataset.id;
        if (btn.dataset.action === "forget") {
          if (!confirm("Retirer ce secret de la liste de cet onglet ? Il ne pourra plus être rattaché à un compte.")) return;
          removePending(KIND, id);
          return;
        }
        if (!confirm("Révoquer ce secret ? Le lien déjà envoyé ne fonctionnera plus.")) return;
        btn.disabled = true;
        try {
          await revokeAnonymousSecret(id);
          removePending(KIND, id);
          toast("Secret révoqué.");
        } catch {
          toast("Action impossible.", "error");
          btn.disabled = false;
        }
      });
    });
  };
  const alive = new Map();
  draw(alive);
  await Promise.all(items.map(async (m) => alive.set(m.id, await isSecretAlive(m.id))));
  if (ticket === anonRender) draw(alive);
}

// ------------------------------------------------------------------ révélation (lien reçu)
async function renderReveal(id, kf) {
  const root = $("view-reveal");
  root.hidden = false;
  $("view-dashboard").hidden = true;

  if (!/^[A-Za-z0-9]{10,40}$/.test(id) || !kf) {
    root.innerHTML = cardError("Lien incomplet", "Il manque la clé de déchiffrement (après le « # » dans l’adresse). Copiez le lien en entier.");
    return;
  }

  root.innerHTML = `<div class="card reveal-box" aria-busy="true"><div class="spinner" style="margin:0 auto"></div></div>`;

  let data;
  try {
    data = await fetchSecret(id);
  } catch {
    root.innerHTML = cardError("Secret introuvable", "Ce secret n’existe plus : il a peut-être déjà été lu par son destinataire, révoqué, ou son délai d’expiration est dépassé.");
    return;
  }

  root.innerHTML = `
    <div class="card reveal-box">
      ${lockIcon()}
      <h1>On vous a envoyé un secret</h1>
      <p class="intro" style="margin:0 auto 1rem">Il ne pourra être affiché qu’une seule fois. Assurez-vous d’être seul·e avant de continuer.</p>
      ${data.hasPassphrase ? `<div class="field" style="max-width:320px;margin:0 auto 1rem;text-align:left">
        <label for="f-reveal-pass">Mot de passe requis</label>
        <input type="password" id="f-reveal-pass" autocomplete="off">
      </div>` : ""}
      <p id="reveal-error" class="error" role="alert"></p>
      <button id="btn-reveal" class="btn btn-primary" type="button">Révéler le secret</button>
    </div>`;

  let failures = 0;
  $("btn-reveal").addEventListener("click", async () => {
    const pass = data.hasPassphrase ? $("f-reveal-pass").value : "";
    const errEl = $("reveal-error");
    const btn = $("btn-reveal");
    if (data.hasPassphrase && !pass) return;
    btn.disabled = true;
    errEl.textContent = "";
    try {
      const plaintext = await openSecret(data, kf, pass);
      await burnSecret(id).catch(() => {});
      showPlaintext(plaintext);
    } catch {
      failures++;
      errEl.textContent = data.hasPassphrase ? "Mot de passe incorrect." : "Lien incorrect ou incomplet.";
      btn.disabled = false;
      await new Promise((r) => setTimeout(r, failures > 3 ? 4000 : 600));
    }
  });
}

function showPlaintext(text) {
  const root = $("view-reveal");
  root.innerHTML = `
    <div class="card reveal-box">
      ${lockIcon(true)}
      <h1>Voici le secret</h1>
      <p class="intro" style="margin:0 auto 0.5rem">Il vient d’être détruit : cette page ne pourra plus l’afficher, même en rechargeant.</p>
      <div class="secret-text" id="secret-text">${escapeHtml(text)}</div>
      <div class="row-btns" style="justify-content:center;display:flex;gap:.5rem;flex-wrap:wrap">
        <button id="btn-copy-secret" class="btn" type="button">Copier</button>
        <button id="btn-done" class="btn btn-primary" type="button">J’ai terminé</button>
      </div>
    </div>`;
  $("btn-copy-secret").addEventListener("click", async () => { if (await copyText(text)) toast("Copié."); });
  $("btn-done").addEventListener("click", () => {
    $("secret-text").textContent = "";
    root.innerHTML = `<div class="card reveal-box">${lockIcon(true)}<h1>Terminé</h1><p class="intro" style="margin:0 auto">Vous pouvez fermer cette page.</p></div>`;
  });
}

function cardError(title, text) {
  return `<div class="card reveal-box">${lockIcon()}<h1>${escapeHtml(title)}</h1><p class="intro" style="margin:0 auto">${escapeHtml(text)}</p></div>`;
}

function lockIcon(open = false) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${open
    ? '<path d="M6 10V8a4 4 0 0 1 7.6-1.8M6 10h10a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
    : '<path d="M6 10V7a5 5 0 0 1 10 0v3M6 10h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
  }</svg>`;
}
