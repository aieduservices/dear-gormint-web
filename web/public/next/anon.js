import { html, esc } from "/next/ui.js?v=1";
import { user } from "/next/auth.js?v=2";

/**
 * The "Post as me" / "Comment as me" switch, off by default. Without sign-in there is no name to show,
 * so readers see a short note instead: the item is posted anonymously as a guest.
 */
export function asMeSwitch(id, checked, label, hint) {
  if (!user())
    return html`<p class="as-me guest-note">
      🕶️ Not signed in: this is posted anonymously as a guest.
      <button type="button" class="text-button" data-action="auth">Sign in</button> to use your name.
    </p>`;
  return html`<label class="as-me"
    ><input type="checkbox" id="${esc(id)}" name="asMe" ${checked ? "checked" : ""} /> ${esc(label)}
    <small>${esc(hint)}</small></label
  >`;
}

/** A small marker for items posted without signing in. */
export function guestTag(item) {
  return item?.guest ? html`<span class="guest-tag" title="Posted without signing in">guest</span>` : "";
}
