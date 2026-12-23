import { html } from "/next/ui.js?v=1";
import { configured, mock, unit } from "/next/data.js?v=1";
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
  save({ ...data, expires: Date.now() + Number(data.expiresIn || 3600) * 1000 });
  if (mode === "signup") {
    await sendVerification(data.idToken).catch(() => {});
    toast("Account created. Check your email to verify it.");
  } else toast("Signed in.");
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
        <button data-action="verify">Resend verification email</button>
        <button data-action="signout">Sign out</button>
        <button class="danger" data-action="delete-account">Delete account</button>
      </div>`,
  );
  const api = await import("/next/api.js?v=10");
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
  const api = await import("/next/api.js?v=10");
  try {
    await api.del("/v2/me", { auth: true });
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
