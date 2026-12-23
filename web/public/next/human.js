// "I'm not a robot": shown only when the server asks (HTTP 428) because guest activity is unusual.
// The browser solves a small SHA-256 puzzle signed by our own server; nothing is sent to anyone else.

const STYLE = `
.hc-backdrop{position:fixed;inset:0;z-index:100;display:grid;place-items:center;padding:16px;background:#0009;backdrop-filter:blur(3px)}
.hc{width:min(92vw,380px);padding:22px;border-radius:20px;background:#171b1e;color:#f1f2ee;border:1px solid #ffffff1f;box-shadow:0 20px 60px -10px #000;font:14px/1.5 "DM Sans",Arial,sans-serif}
.hc h2{margin:0 0 6px;font:700 24px/1.1 "Barlow Condensed","Arial Narrow",sans-serif}
.hc p{margin:0 0 14px;color:#c2cacb}
.hc-box{display:flex;align-items:center;gap:12px;padding:14px 16px;border-radius:14px;border:1px solid #ffffff26;background:#0f1214;cursor:pointer;font-weight:700}
.hc-box input{width:26px;height:26px;margin:0;accent-color:#ffb020;cursor:pointer}
.hc-box[aria-busy=true]{cursor:progress}
.hc-bar{height:4px;margin-top:10px;border-radius:9px;background:#ffffff14;overflow:hidden}
.hc-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#ffb020,#ff4d8d);transition:width .15s}
.hc small{display:block;margin-top:12px;color:#8f9a9c}
.hc-row{display:flex;justify-content:space-between;align-items:center;margin-top:14px}
.hc-row button{border:0;background:none;color:#ffb020;font:700 13px "DM Sans",Arial,sans-serif;cursor:pointer;padding:6px 0}
.hc-row .hc-cancel{color:#a9b4b6}`;

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Finds the number whose SHA-256 with the salt equals the challenge, hashing in parallel batches. */
export async function solve(challenge, onProgress = () => {}) {
  const batch = 800;
  for (let start = 0; start <= challenge.maxnumber; start += batch) {
    const end = Math.min(start + batch, challenge.maxnumber + 1);
    const hashes = await Promise.all(Array.from({ length: end - start }, (_, i) => sha256Hex(challenge.salt + (start + i))));
    const hit = hashes.indexOf(challenge.challenge);
    if (hit >= 0) {
      const payload = { algorithm: "SHA-256", salt: challenge.salt, number: start + hit, challenge: challenge.challenge, signature: challenge.signature };
      return btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
    onProgress(end / (challenge.maxnumber + 1));
  }
  throw Error("Could not complete the check. Please try again.");
}

/**
 * Shows the check and resolves with { proof } once the box is ticked and solved,
 * { signIn: true } if the person chose to sign in instead, or rejects when cancelled.
 */
export function verify(challenge) {
  if (!document.getElementById("hc-style")) {
    const style = document.createElement("style");
    style.id = "hc-style";
    style.textContent = STYLE;
    document.head.append(style);
  }
  return new Promise((resolve, reject) => {
    const back = document.createElement("div");
    back.className = "hc-backdrop";
    back.innerHTML = `<div class="hc" role="dialog" aria-modal="true" aria-labelledby="hc-title">
        <h2 id="hc-title">Quick check</h2>
        <p>We’re seeing a lot of activity right now. Tick the box so we know a person is posting.</p>
        <label class="hc-box"><input type="checkbox" /> <span>I’m not a robot</span></label>
        <div class="hc-bar" hidden><i></i></div>
        <small>No tracking: your browser solves a small puzzle. Nothing is sent to anyone else.</small>
        <div class="hc-row"><button type="button" class="hc-signin">Sign in instead</button><button type="button" class="hc-cancel">Cancel</button></div>
      </div>`;
    document.body.append(back);
    const box = back.querySelector("input");
    const bar = back.querySelector(".hc-bar");
    const close = () => back.remove();
    box.focus();
    back.querySelector(".hc-cancel").onclick = () => {
      close();
      reject(Error("Check cancelled. Your post was not sent."));
    };
    back.querySelector(".hc-signin").onclick = () => {
      close();
      resolve({ signIn: true });
    };
    box.onchange = async () => {
      if (!box.checked) return;
      box.disabled = true;
      back.querySelector(".hc-box").setAttribute("aria-busy", "true");
      back.querySelector(".hc-box span").textContent = "Checking…";
      bar.hidden = false;
      try {
        const proof = await solve(challenge, (share) => (bar.querySelector("i").style.width = Math.round(share * 100) + "%"));
        back.querySelector(".hc-box span").textContent = "✓ Thanks!";
        setTimeout(close, 400);
        resolve({ proof });
      } catch (error) {
        close();
        reject(error);
      }
    };
  });
}
