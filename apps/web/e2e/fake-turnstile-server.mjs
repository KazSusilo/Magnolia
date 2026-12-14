// A stand-in for Cloudflare's Turnstile script, served locally for the browser tests only (#16).
//
// Why a server: the tests used to swap the script in by intercepting the browser's request to
// challenges.cloudflare.com. On a busy computer, desktop Safari sometimes never finished that hand-off, so the
// human check never arrived and every Safari test after it failed. A plain local address has no such step.
// Started by playwright.config.ts; listens on 127.0.0.1 only (never on the network). Not part of the website.
import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";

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

// #51: also a stand-in for PostHog, so the test website's stats never leave this computer. It keeps every event it's
// sent (in memory) and hands them back at /posthog-events for the tests to check.
const events = [];
function readEvents(raw, query) {
  let text = raw.toString("utf8");
  if (query.get("compression") === "gzip-js" || (raw[0] === 0x1f && raw[1] === 0x8b)) {
    text = gunzipSync(raw).toString("utf8");
  } else if (text.startsWith("data=")) {
    text = Buffer.from(decodeURIComponent(text.slice(5)), "base64").toString("utf8");
  }
  const body = JSON.parse(text);
  const list = Array.isArray(body) ? body : Array.isArray(body.batch) ? body.batch : [body];
  for (const e of list) events.push(e);
}
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type",
  "access-control-allow-methods": "POST, GET, OPTIONS",
};

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  if (req.method === "OPTIONS") {
    res.writeHead(204, cors).end();
  } else if (path === "/posthog-events") {
    res.writeHead(200, { "content-type": "application/json", ...cors }).end(JSON.stringify(events));
  } else if (req.method === "POST" && /^\/(e|i\/v0\/e|batch|capture)\/?$/.test(path)) {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        readEvents(Buffer.concat(chunks), url.searchParams);
      } catch {
        events.push({ event: "(unreadable)" });
      }
      res.writeHead(200, { "content-type": "application/json", ...cors }).end('{"status":1}');
    });
  } else if (path === "/health") {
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
