// A stand-in for Cloudflare's Turnstile script, served locally for the browser tests only (#16).
//
// Why a server: the tests used to swap the script in by intercepting the browser's request to
// challenges.cloudflare.com. On a busy computer, desktop Safari sometimes never finished that hand-off, so the
// human check never arrived and every Safari test after it failed. A plain local address has no such step.
// Started by playwright.config.ts; listens on 127.0.0.1 only (never on the network). Not part of the website.
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_TURNSTILE_PORT ?? 3199);

// It hands out a token shortly after rendering (like Cloudflare's always-pass test key) and a fresh one on reset.
// The test realtime server checks those tokens here too (/siteverify, #17), not with Cloudflare over the internet:
// a slow moment on the network had left "Create booth" hanging past the tests' 5 s. Like Cloudflare's always-pass
// TEST secret, it passes any token (its own, or the real test widget's), and fails an empty one.
const SCRIPT = `
(() => {
  const widgets = {};
  let next = 0;
  const issue = (id) => setTimeout(() => widgets[id] && widgets[id].callback("e2e-" + Date.now() + "-" + id), 30);
  window.turnstile = {
    render(el, options) {
      const id = "w" + next++;
      widgets[id] = options;
      el.textContent = "Human check (test stand-in)";
      issue(id);
      return id;
    },
    reset(id) { issue(id); },
    remove(id) { delete widgets[id]; },
  };
})();
`;

createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname;
  if (path === "/health") {
    res.writeHead(200, { "content-type": "text/plain" }).end("ok");
  } else if (path === "/siteverify" && req.method === "POST") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const success = /name="response"\r\n\r\n[^\r]/.test(body);
      // (#44 P6: like Cloudflare, it says where the check was solved: the tests' website on 127.0.0.1.)
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ success, hostname: "127.0.0.1" }));
    });
  } else if (path === "/turnstile.js") {
    res
      .writeHead(200, { "content-type": "text/javascript", "cache-control": "no-store" })
      .end(SCRIPT);
  } else {
    res.writeHead(404).end();
  }
}).listen(PORT, "127.0.0.1");
