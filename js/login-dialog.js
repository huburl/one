// Fenêtre de connexion : Google ou e-mail + mot de passe (connexion, création de compte,
// mot de passe oublié).
// FICHIER PARTAGÉ : identique dans « one » et « paste ».
import {
  signInWithGoogle, signInWithEmail, signUpWithEmail, resetPassword, authErrorMessage,
  MIN_PASSWORD_LENGTH,
} from "./auth.js";

const GOOGLE_ICON = `<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

const TITLES = { signin: "Se connecter", signup: "Créer un compte", reset: "Mot de passe oublié" };
const SUBMITS = { signin: "Se connecter", signup: "Créer mon compte", reset: "Envoyer le lien" };

let dlg = null;
let mode = "signin";

function build() {
  dlg = document.createElement("dialog");
  dlg.id = "login-dialog";
  dlg.className = "login-dialog";
  dlg.setAttribute("aria-labelledby", "ld-title");
  dlg.innerHTML = `
    <form method="dialog" class="ld-close-form"><button class="icon-btn ld-close" aria-label="Fermer" value="cancel">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
    </button></form>
    <h2 id="ld-title">Se connecter</h2>
    <p class="hint ld-why">Connecté, vos nouveaux secrets et pastes ne sont plus limités à 5 jours, et ceux créés sans compte dans cet onglet sont rattachés automatiquement à votre compte.</p>
    <div id="ld-google-wrap">
      <button id="ld-google" class="btn btn-google ld-google" type="button"><span class="g-badge">${GOOGLE_ICON}</span>Continuer avec Google</button>
      <p class="ld-or"><span>ou avec votre e-mail</span></p>
    </div>
    <form id="ld-form" novalidate>
      <div class="field" id="ld-name-field" hidden>
        <label for="ld-name">Nom affiché (facultatif)</label>
        <input type="text" id="ld-name" autocomplete="name" maxlength="80">
      </div>
      <div class="field">
        <label for="ld-email">Adresse e-mail</label>
        <input type="email" id="ld-email" autocomplete="email" required>
      </div>
      <div class="field" id="ld-pass-field">
        <label for="ld-pass">Mot de passe</label>
        <input type="password" id="ld-pass" autocomplete="current-password" minlength="6">
        <p class="hint" id="ld-pass-hint" hidden>${MIN_PASSWORD_LENGTH} caractères minimum. Un e-mail de vérification vous sera envoyé.</p>
      </div>
      <p id="ld-error" class="error" role="alert"></p>
      <p id="ld-info" class="ld-info" role="status"></p>
      <button id="ld-submit" class="btn btn-primary wide" type="submit">Se connecter</button>
    </form>
    <p class="ld-links">
      <button type="button" class="link-btn" data-mode="reset" id="ld-to-reset">Mot de passe oublié ?</button>
      <button type="button" class="link-btn" data-mode="signup" id="ld-to-signup">Créer un compte</button>
      <button type="button" class="link-btn" data-mode="signin" id="ld-to-signin" hidden>J’ai déjà un compte</button>
    </p>`;
  document.body.appendChild(dlg);

  const $ = (id) => dlg.querySelector("#" + id);

  $("ld-google").addEventListener("click", async () => {
    clearMessages();
    try {
      await signInWithGoogle();
      // La fenêtre se ferme dès que l'état de connexion change (closeLoginDialog).
    } catch (err) {
      $("ld-error").textContent = authErrorMessage(err);
    }
  });

  dlg.querySelectorAll(".ld-links [data-mode]").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));

  $("ld-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    clearMessages();
    const email = $("ld-email").value.trim();
    const pass = $("ld-pass").value;
    if (!email) { $("ld-error").textContent = "Saisissez votre adresse e-mail."; return; }
    if (mode !== "reset" && !pass) { $("ld-error").textContent = "Saisissez votre mot de passe."; return; }
    const btn = $("ld-submit");
    btn.disabled = true;
    try {
      if (mode === "signin") await signInWithEmail(email, pass);
      else if (mode === "signup") await signUpWithEmail(email, pass, $("ld-name").value);
      else {
        await resetPassword(email);
        // Réponse identique que le compte existe ou non (pas d'énumération des adresses)
        $("ld-info").textContent = "Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d’être envoyé. Pensez à vérifier vos indésirables.";
      }
    } catch (err) {
      if (mode === "reset" && err.code === "auth/user-not-found") {
        $("ld-info").textContent = "Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d’être envoyé.";
      } else {
        $("ld-error").textContent = authErrorMessage(err);
      }
    } finally {
      btn.disabled = false;
    }
  });

  dlg.addEventListener("close", () => { $("ld-pass").value = ""; });
}

function clearMessages() {
  dlg.querySelector("#ld-error").textContent = "";
  dlg.querySelector("#ld-info").textContent = "";
}

function setMode(next) {
  mode = next;
  const $ = (id) => dlg.querySelector("#" + id);
  clearMessages();
  $("ld-title").textContent = TITLES[mode];
  $("ld-submit").textContent = SUBMITS[mode];
  $("ld-google-wrap").hidden = mode === "reset";
  $("ld-name-field").hidden = mode !== "signup";
  $("ld-pass-field").hidden = mode === "reset";
  $("ld-pass-hint").hidden = mode !== "signup";
  $("ld-pass").setAttribute("autocomplete", mode === "signup" ? "new-password" : "current-password");
  $("ld-to-reset").hidden = mode !== "signin";
  $("ld-to-signup").hidden = mode === "signup";
  $("ld-to-signin").hidden = mode === "signin";
}

export function openLoginDialog(initialMode = "signin") {
  if (!dlg) build();
  setMode(initialMode);
  if (!dlg.open) dlg.showModal();
  dlg.querySelector(initialMode === "signin" ? "#ld-google" : "#ld-email").focus();
}

export function closeLoginDialog() {
  if (dlg?.open) dlg.close();
}
