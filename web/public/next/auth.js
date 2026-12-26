import { html } from "/next/ui.js?v=1";
import { configured, mock, unit } from "/next/data.js?v=4";
import { sheet, closeSheet, toast, esc } from "/next/ui.js?v=1";
import { icon } from "/next/icons.js?v=1";

const key = "nx-auth";
let current = null;
let refresh = null;
let pending = [];

function stored() {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function save(value) {
  localStorage.setItem(key, JSON.stringify(value));
  current = value;
  window.dispatchEvent(new Event("nx-auth"));
}

export function user() {
  return current || stored();
}

export function signout() {
  localStorage.removeItem(key);
  current = null;
  window.dispatchEvent(new Event("nx-auth"));
  toast("Signed out.");
}

function firebaseError(code) {
  const errors = {
    EMAIL_EXISTS: "An account already exists for this email.",
    EMAIL_NOT_FOUND: "No account was found for this email.",
    INVALID_LOGIN_CREDENTIALS: "The email or password is incorrect.",
    INVALID_PASSWORD: "The email or password is incorrect.",
    WEAK_PASSWORD: "Use a password with at least 8 characters.",
    INVALID_EMAIL: "Enter a valid email address.",
    CREDENTIAL_TOO_OLD_LOGIN_AGAIN: "Sign in again to confirm this change.",
    USER_DISABLED: "This account is disabled.",
    TOO_MANY_ATTEMPTS_TRY_LATER: "Too many attempts. Try again later.",
    INVALID_IDP_RESPONSE: "Google sign-in did not complete. Try again.",
    OPERATION_NOT_ALLOWED: "Google sign-in is not available yet.",
  };
  return errors[code] || "Could not complete this request. Try again.";
}

async function firebase(action, body) {
  const k = configured("KEY");
  if (mock()) {
    if (action === "lookup") return { users: [{ emailVerified: true }] };
    if (action === "delete") return {};
    return {
      idToken: "mock-token",
      refreshToken: "mock-refresh",
      expiresIn: "3600",
      localId: "sample-user",
      email: body.email || "sample@example.test",
      displayName: "Sample Person",
    };
  }
  if (!k) throw Error("Sign-in is not available yet");
  const response = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:" + action + "?key=" + encodeURIComponent(k),
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
  );
  const data = await response.json();
  if (!response.ok) {
    const code = data.error?.message?.split(" ")[0];
    const error = Error(firebaseError(code));
    error.code = code;
    throw error;
  }
  return data;
}

export async function token(force = false) {
  const value = user();
  if (!value) return "";
  if (!force && value.expires && value.expires - Date.now() > 60000) return value.idToken;
  if (!value.refreshToken) return "";
  if (!refresh) {
    refresh = (async () => {
      if (mock()) return { ...value, idToken: "mock-token", expires: Date.now() + 3600000 };
      const k = configured("KEY");
      if (!k) return value;
      const response = await fetch("https://securetoken.googleapis.com/v1/token?key=" + encodeURIComponent(k), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: value.refreshToken }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 400) signout();
        throw Error("Please sign in again.");
      }
      return {
        ...value,
        idToken: data.id_token,
        refreshToken: data.refresh_token,
        expires: Date.now() + Number(data.expires_in) * 1000,
      };
    })();
  }
  try {
    const next = await refresh;
    save(next);
    return next.idToken || "";
  } finally {
    refresh = null;
  }
}

export function ensure() {
  if (user()) return Promise.resolve(user());
  return new Promise((resolve) => {
    pending.push(resolve);
    auth("signin");
  });
}

const sendVerification = (idToken) =>
  firebase("sendOobCode", { requestType: "VERIFY_EMAIL", idToken, continueUrl: "https://deargormint.com/next" });

// Google sign-in. The client ID comes from the Firebase project itself, so the button appears as soon as
// the Google provider is switched on there, with nothing else to deploy.
const SDK = "https://www.gstatic.com/firebasejs/13.5.1/";
let googleClient = null;
let sdk = null;

// Firebase only accepts its own domain here (deargormint.com is served by another Hosting project).
const authHandler = () => `https://${configured("AUTH_DOMAIN") || location.host}/__/auth/handler`;

export function googleClientId() {
  if (mock()) return Promise.resolve("mock-client.apps.googleusercontent.com");
  if (!googleClient) {
    googleClient = firebase("createAuthUri", { providerId: "google.com", continueUri: authHandler() })
      .then((data) => new URL(data.authUri).searchParams.get("client_id") || "")
      .catch(() => "");
  }
  return googleClient;
}

// Inside the Android app, Google refuses sign-in pages in a WebView, so the app signs in natively and hands
// the page a Google ID token. The bridge exists only on deargormint.com pages.
function appBridge() {
  const bridge = window.DearGormintApp;
  return bridge && typeof bridge.postMessage === "function" ? bridge : null;
}

const inApp = () => /DearGormintApp/.test(navigator.userAgent);

function appGoogleToken(clientId) {
  const bridge = appBridge();
  return new Promise((resolve, reject) => {
    bridge.onmessage = (event) => {
      bridge.onmessage = null;
      let reply = {};
      try {
        reply = JSON.parse(event.data);
      } catch {}
      if (reply.idToken) resolve(reply.idToken);
      else reject(Object.assign(Error(reply.error || "Google sign-in was cancelled."), { quiet: reply.cancelled }));
    };
    bridge.postMessage(JSON.stringify({ type: "google-sign-in", clientId }));
  });
}

function loadSdk() {
  if (!sdk) {
    sdk = Promise.all([import(SDK + "firebase-app.js"), import(SDK + "firebase-auth.js")]).then(([app, mod]) => {
      const instance = app.initializeApp(
        { apiKey: configured("KEY"), authDomain: configured("AUTH_DOMAIN") },
        "nx-google",
      );
      // Tokens live in our own storage (nx-auth), not in a second copy kept by the SDK.
      const auth = mod.initializeAuth(instance, {
        persistence: mod.inMemoryPersistence,
        popupRedirectResolver: mod.browserPopupRedirectResolver,
      });
      return { auth, mod };
    });
    sdk.catch(() => (sdk = null));
  }
  return sdk;
}

async function webGoogle() {
  const { auth, mod } = await loadSdk();
  const provider = new mod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const { user: account } = await mod.signInWithPopup(auth, provider);
  const result = await account.getIdTokenResult();
  const data = {
    idToken: result.token,
    refreshToken: account.refreshToken,
    expiresIn: String(Math.max(60, Math.floor((Date.parse(result.expirationTime) - Date.now()) / 1000))),
    localId: account.uid,
    email: account.email,
    displayName: account.displayName,
  };
  await mod.signOut(auth).catch(() => {});
  return data;
}

async function google() {
  if (mock()) return firebase("signInWithIdp", { email: "google@example.test" });
  const clientId = await googleClientId();
  if (!clientId) throw Error("Google sign-in is not available yet.");
  if (!appBridge()) return webGoogle();
  const idToken = await appGoogleToken(clientId);
  const data = await firebase("signInWithIdp", {
    postBody: "id_token=" + encodeURIComponent(idToken) + "&providerId=google.com",
    requestUri: authHandler(),
    returnSecureToken: true,
  });
  if (data.needConfirmation) throw Error("This email already has a password account. Sign in with your password.");
  return data;
}

async function signedIn(data, message) {
  save({ ...data, expires: Date.now() + Number(data.expiresIn || 3600) * 1000 });
  toast(message);
  const waiting = pending.splice(0);
  closeSheet();
  if (sessionStorage.getItem("nx-delete-pending") === "1") {
    await firebase("delete", { idToken: await token() });
    sessionStorage.removeItem("nx-delete-pending");
    signout();
  }
  if (location.hash.startsWith("#/i/")) window.dispatchEvent(new HashChangeEvent("hashchange"));
  for (const resolve of waiting) resolve(user());
}

const GOOGLE_G = `<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

function showGoogle() {
  const slot = document.querySelector("#google-slot");
  if (!slot) return;
  // In an older app without the native bridge a popup cannot work, so offer email only.
  if (inApp() && !appBridge() && !mock()) return;
  googleClientId().then((clientId) => {
    if (!clientId || !slot.isConnected) return;
    if (!appBridge() && !mock()) loadSdk().catch(() => {}); // popups must open straight from the tap, so load the SDK now
    slot.innerHTML = `<button type="button" class="google-btn" id="google-btn">${GOOGLE_G}<span>Continue with Google</span></button><div class="or"><span>or use email</span></div>`;
    slot.querySelector("#google-btn").onclick = async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await signedIn(await google(), "Signed in with Google.");
      } catch (error) {
        const code = error.code || "";
        if (!error.quiet && !/popup-closed|cancelled-popup/.test(code)) {
          const box = document.querySelector("#auth-error");
          if (box) box.textContent = /popup-blocked/.test(code) ? "Allow pop-ups for this site, then try again." : error.message;
        }
      } finally {
        button.disabled = false;
      }
    };
  });
}

async function authenticate(mode, form) {
  const fd = new FormData(form);
  const email = fd.get("email");
  const password = fd.get("password");
  if (mode === "reset") {
    await firebase("sendOobCode", { requestType: "PASSWORD_RESET", email });
    toast("If an account exists, a reset link has been sent.");
    return;
  }
  if (password.length < 8) throw Error("Use a password with at least 8 characters.");
  const data = await firebase(mode === "signup" ? "signUp" : "signInWithPassword", {
    email,
    password,
    returnSecureToken: true,
  });
  if (mode === "signup") await sendVerification(data.idToken).catch(() => {});
  await signedIn(data, mode === "signup" ? "Account created. Check your email to verify it." : "Signed in.");
}

export function auth(mode = "signin") {
  if (user() && mode === "signin") return account();
  const title =
    mode === "signup" ? "Create an account." : mode === "reset" ? "Reset your password." : "Good to see you.";
  sheet(
    html`<div class="sheet-head">
        <span class="eyebrow">YOUR ACCOUNT</span>
        <h2 id="sheet-title">${title}</h2>
        <p>
          ${!mock() && !configured("KEY")
            ? "Sign-in is not available yet"
            : "Sign in to post, follow and join the discussion."}
        </p>
      </div>
      ${mode !== "reset" ? html`<div id="google-slot"></div>` : ""}
      <form id="auth-form">
        <label
          >Email<input name="email" type="email" required autocomplete="email" placeholder="you@example.com" />
        </label>
        ${mode !== "reset"
          ? html`<label
              >Password<input
                name="password"
                type="password"
                required
                minlength="8"
                autocomplete="${mode === "signup" ? "new-password" : "current-password"}"
                placeholder="At least 8 characters"
            /></label>`
          : ""}
        <p class="error" id="auth-error" role="status"></p>
        <button class="primary" type="submit">
          ${mode === "signup" ? "Create account" : mode === "reset" ? "Send reset link" : "Sign in"}
          ${icon("arrow", 17)}
        </button>
      </form>
      <div class="auth-links">
        <button data-action="auth-reset">Forgot password?</button>
        <button data-action="${mode === "signup" ? "auth" : "auth-signup"}">
          ${mode === "signup" ? "Sign in" : "Create an account"}
        </button>
      </div>`,
    () => (pending = []), // closing the form cancels what was waiting for it
  );
  showGoogle();
  document.querySelector("#auth-form").onsubmit = async (event) => {
    event.preventDefault();
    const button = event.target.querySelector("[type=submit]");
    button.disabled = true;
    try {
      await authenticate(mode, event.target);
    } catch (error) {
      document.querySelector("#auth-error").textContent = error.message;
    } finally {
      button.disabled = false;
    }
  };
}

export async function lookup() {
  if (!user()) return null;
  const data = await firebase("lookup", { idToken: await token() });
  return data.users?.[0] || null;
}

export async function verified() {
  try {
    return (await lookup())?.emailVerified === true;
  } catch {
    return false;
  }
}

export async function resend() {
  try {
    await sendVerification(await token());
    toast("Verification email sent.");
  } catch (error) {
    toast(error.message);
  }
}

export function verificationPanel() {
  if (document.querySelector("#verify-panel")) return;
  const panel = document.createElement("div");
  panel.id = "verify-panel";
  panel.className = "inline-panel";
  panel.innerHTML = html`<h3>Confirm your email</h3>
    <p>Check your email, then try again.</p>
    <button data-action="verify">Resend verification email</button>
    <button data-action="verified">I have confirmed</button>`;
  (document.querySelector("#sheet-content") || document.querySelector("#dossier-content")).prepend(panel);
}

export async function confirmed() {
  try {
    await token(true);
    const data = await lookup();
    if (data?.emailVerified) {
      sessionStorage.removeItem("nx-unverified");
      document.querySelector("#verify-panel")?.remove();
      toast("Email confirmed.");
    } else toast("Email is not confirmed yet.");
  } catch (error) {
    toast(error.message);
  }
}

export async function account() {
  const value = user();
  sheet(
    html`<div class="sheet-head">
        <span class="eyebrow">YOUR ACCOUNT</span>
        <h2 id="sheet-title">Your details.</h2>
        <p>Public posts show only your name and handle.</p>
      </div>
      <form id="account-form">
        <label>Name<input name="name" value="${esc(value?.displayName || "")}" /> </label>
        <label
          >Handle<input name="handle" pattern="[a-z0-9_]{3,20}" placeholder="your_handle" />
          <small>3–20 lowercase letters, numbers or underscore.</small>
        </label>
        <div class="home-card">
          <strong>Home</strong>
          <p id="home-name">No home set</p>
          <button type="button" data-action="change-home">Change home</button>
        </div>
        <p class="muted">Open a place and choose “Set as my home”.</p>
        <button class="primary" type="submit">Save changes</button>
      </form>
      <div class="auth-links">
        ${value?.app
          ? html`<p class="muted">You are signed in through the app. Sign out or delete your account on its Me page.</p>`
          : html`<button data-action="verify">Resend verification email</button>
              <button data-action="signout">Sign out</button>
              <button class="danger" data-action="delete-account">Delete account</button>`}
      </div>`,
  );
  const api = await import("/next/api.js?v=15");
  try {
    const profile = await api.get("/v2/me", { auth: true });
    for (const name of ["name", "handle"]) {
      const input = document.querySelector(`[name=${name}]`);
      if (input && profile[name]) input.value = profile[name];
    }
    if (profile.home) {
      const home = await unit(profile.home, {
        district: profile.homePath?.find((x) => x.startsWith("D")),
        path: profile.homePath,
      }).catch(() => null);
      document.querySelector("#home-name").textContent = home?.name || "Home set";
    }
    document.querySelector("#account-form").onsubmit = async (event) => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.target));
      if (!/^[a-z0-9_]{3,20}$/.test(data.handle)) return toast("Use 3–20 lowercase letters, numbers or underscore.");
      try {
        await api.put("/v2/me", data, { auth: true });
        toast("Changes saved.");
      } catch (error) {
        toast(error.message);
      }
    };
  } catch {}
}

export async function deleteAccount() {
  sheet(
    html`<div class="sheet-head">
        <h2 id="sheet-title">Delete your account?</h2>
        <p>Your posts and comments will be anonymised.</p>
      </div>
      <div class="auth-links">
        <button class="danger" data-action="delete-account-confirm">Delete account</button>
        <button data-action="close-sheet">Cancel</button>
      </div>`,
  );
}

export async function deleteAccountConfirm() {
  const api = await import("/next/api.js?v=15");
  try {
    await api.del("/v2/me", { auth: true });
    const app = await fetch(configured("APP") + "/me", {
      method: "DELETE",
      headers: { Authorization: "Bearer " + (await token()) },
    });
    if (!app.ok && app.status !== 404) throw Error("Your account was not fully deleted. Try again.");
    await firebase("delete", { idToken: await token() });
    signout();
    closeSheet();
  } catch (error) {
    if (error.code === "CREDENTIAL_TOO_OLD_LOGIN_AGAIN") {
      sessionStorage.setItem("nx-delete-pending", "1");
      signout();
      auth("signin");
      toast("Sign in again to confirm account deletion.");
    } else toast(error.message);
  }
}
