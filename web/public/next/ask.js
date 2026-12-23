import { html } from "/next/ui.js?v=1";
import { post, below } from "/next/api.js?v=11";
import { sheet, esc, toast, empty } from "/next/ui.js?v=1";
import { icon } from "/next/icons.js?v=1";
export function ask(u) {
  sheet(
    html`<div class="sheet-head">
        <span class="eyebrow">ASK THE PUBLIC RECORD</span>
        <h2 id="sheet-title">Ask about this place.</h2>
        <p>${esc(u.name)} · Answers use available public facts and cite sources.</p>
      </div>
      <form id="ask-form">
        <label>Your question<input name="q" required placeholder="What is happening with local works?" /> </label>
        <button class="primary" type="submit">Ask ${icon("arrow", 17)}</button>
      </form>
      <div id="ask-answer" aria-live="polite"></div>`,
  );
  document.querySelector("#ask-form").onsubmit = async (e) => {
    e.preventDefault();
    const q = new FormData(e.target).get("q"),
      root = document.querySelector("#ask-answer");
    root.innerHTML = '<p class="muted">Looking through the public record…</p>';
    try {
      const j = await post("/v2/ai/ask", below({ unit: u.id, q, path: u.path }, u.id));
      root.innerHTML = html`<div class="answer">
        <span class="eyebrow">${j.ai ? "AI ANSWER" : "AUTOMATIC ANSWER"}</span>
        <p>${esc(j.text)}</p>
        <h4>Sources</h4>
        ${(j.sources || [])
          .map(
            (x) =>
              html`<a
                class="portal"
                href="${esc(x.url.startsWith("https:") ? x.url : "#")}"
                target="_blank"
                rel="noopener"
                >${esc(x.name)} ${icon("external", 15)}</a
              >`,
          )
          .join("") || '<p class="muted">No sources available.</p>'}
      </div>`;
    } catch {
      root.innerHTML = empty("The answer is not available yet", "Try again when the service is available.");
    }
  };
}
