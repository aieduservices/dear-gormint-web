import { post } from "/next/api.js?v=15";
import { html } from "/next/ui.js?v=1";

/*
 * Readers can add an office's contact they know, with the page that shows it. A tip is only a hint: the server's
 * researchers publish a contact once they find it on an official page. All searching happens on the server.
 */

export function sendHints(body) {
  return post("/v2/research/hints", body);
}

const https = (value) => {
  try {
    const url = new URL(String(value || "").trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
};

/* ---------- Reader tips ---------- */

const EMAIL = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/;
/** "Know their contact? Add it": email and/or phone, with the page that shows it. */
export function tipForm(container, { unit, district, role, label }) {
  container.hidden = false;
  container.innerHTML = html`<form class="rs-tip" novalidate>
    <b>Know their contact? Add it</b>
    <label>Email<input name="email" type="email" inputmode="email" autocomplete="off" placeholder="office@….gov.in" /></label>
    <label>Phone<input name="phone" type="tel" inputmode="tel" autocomplete="off" placeholder="0651-…" /></label>
    <label>Name of the officer <small>(optional)</small><input name="person" type="text" autocomplete="off" /></label>
    <label>Where did you see it? <small>(link, required)</small><input name="source" type="url" inputmode="url" required placeholder="https://…" /></label>
    <p class="rs-error" role="status"></p>
    <div class="rs-actions"><button type="submit" class="primary">Send tip</button><button type="button" class="rs-cancel">Cancel</button></div>
    <small class="muted">Only official contacts, please. We check every tip on the linked page before showing it.</small>
  </form>`;
  const form = container.querySelector("form");
  const error = form.querySelector(".rs-error");
  form.querySelector(".rs-cancel").onclick = () => {
    container.hidden = true;
    container.replaceChildren();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    const email = form.elements.email.value.trim();
    const phone = form.elements.phone.value.trim();
    const source = https(form.elements.source.value);
    error.textContent =
      !email && !phone
        ? "Add an email or a phone number."
        : email && !EMAIL.test(email)
          ? "That email does not look right."
          : phone && (phone.replace(/\D/g, "").length < 6 || phone.replace(/\D/g, "").length > 13)
            ? "That phone number does not look right."
            : !source
              ? "Add the link to the page where you saw it."
              : "";
    if (error.textContent) return;
    const button = form.querySelector("[type=submit]");
    button.disabled = true;
    try {
      await sendHints({
        source: "tip",
        unit,
        ...(district ? { district } : {}),
        role,
        tip: { email, phone, person: form.elements.person.value.trim().slice(0, 120), source },
        results: [{ url: source, title: "Reader tip: " + (label || role), snippet: "" }],
      });
      container.innerHTML = html`<p class="rs-thanks">✅ Thank you! We will check it on the page you linked.</p>`;
    } catch (failure) {
      error.textContent = failure.message;
      button.disabled = false;
    }
  };
  form.elements.email.focus();
}
