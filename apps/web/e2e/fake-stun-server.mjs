// A STUN stand-in for the browser tests only (#80): Doodle's test build points its STUN at this instead of
// Cloudflare's (NEXT_PUBLIC_E2E_STUN_URL, see src/features/doodle/e2e.ts).
//
// Why: Doodle needs no camera, and without camera access desktop WebKit hides a page's own network addresses. So two
// WebKit pages on one CI machine could only find each other through Cloudflare's STUN, and that depended on the
// machine's network (it failed 3 of 3 on one runner while the same test passed on another). This answers on the
// machine itself, so the tests never need the internet for it.
//
// What: the smallest part of STUN the browsers use, a Binding request (RFC 5389) answered with the address it came
// from (XOR-MAPPED-ADDRESS); anything else is ignored. A short script rather than a package: about 60 lines, nothing
// to install or pin, and nothing it can do beyond that one answer.
// Started by playwright.config.ts; listens on 127.0.0.1 only (never on the network): UDP for STUN, and TCP on the
// same port for /health (so the tests know it's up) and /count (how many requests it answered). Not part of the
// website.
import { createSocket } from "node:dgram";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const COOKIE = 0x2112a442;
const HOST = "127.0.0.1";

/** The answer to a STUN Binding request from address:port, or null for anything else. */
export function bindingResponse(req, address, port) {
  if (req.length < 20 || (req[0] & 0xc0) !== 0) return null;
  if (req.readUInt16BE(0) !== 0x0001 || req.readUInt32BE(4) !== COOKIE) return null;
  if (req.readUInt16BE(2) !== req.length - 20) return null;
  const ip = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(address);
  if (!ip) return null;
  const res = Buffer.alloc(32);
  res.writeUInt16BE(0x0101, 0); // Binding success
  res.writeUInt16BE(12, 2);
  res.writeUInt32BE(COOKIE, 4);
  req.copy(res, 8, 8, 20); // the transaction id
  res.writeUInt16BE(0x0020, 20); // XOR-MAPPED-ADDRESS
  res.writeUInt16BE(8, 22);
  res[24] = 0;
  res[25] = 0x01; // IPv4
  res.writeUInt16BE((port ^ (COOKIE >>> 16)) & 0xffff, 26);
  const n = ((+ip[1] << 24) | (+ip[2] << 16) | (+ip[3] << 8) | +ip[4]) >>> 0;
  res.writeUInt32BE((n ^ COOKIE) >>> 0, 28);
  return res;
}

/** Starts it on 127.0.0.1 (port 0: any free one). */
export async function startFakeStun(port) {
  let bindings = 0;
  const udp = createSocket("udp4");
  udp.on("message", (msg, from) => {
    const res = bindingResponse(msg, from.address, from.port);
    if (!res) return;
    bindings++;
    udp.send(res, from.port, from.address);
  });
  await new Promise((resolve, reject) => {
    udp.once("error", reject);
    udp.bind(port, HOST, resolve);
  });
  const bound = udp.address().port;
  const http = createServer((req, res) => {
    if (req.url === "/health") return res.writeHead(200).end("ok");
    if (req.url === "/count") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ bindings }));
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve, reject) => {
    http.once("error", reject);
    http.listen(bound, HOST, resolve);
  });
  // Started: from here a socket error is logged, never a crash mid-run (#80 review: the once() above is used up by
  // the first one, and a second with no listener would end the process).
  for (const [name, s] of [
    ["udp", udp],
    ["http", http],
  ]) {
    s.removeAllListeners("error");
    s.on("error", (err) => console.error(`fake STUN (${name}):`, err.message));
  }
  const pick = (a) => ({ address: a.address, port: a.port });
  return {
    port: bound,
    udpAddress: () => pick(udp.address()),
    httpAddress: () => pick(http.address()),
    sockets: { udp, http },
    stop: () =>
      new Promise((resolve) => {
        udp.close();
        http.close(() => resolve());
      }),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const server = await startFakeStun(Number(process.env.FAKE_STUN_PORT ?? 3479));
  console.log(`fake STUN on ${HOST}:${server.port} (UDP; health and count over TCP)`);
}
