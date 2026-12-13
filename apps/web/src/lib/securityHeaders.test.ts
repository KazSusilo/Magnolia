import { describe, expect, it } from "vitest";
import { securityHeaders } from "./securityHeaders";

/** #44 P3: security headers on every page (the `_headers` file Cloudflare serves with the static site). */
const file = securityHeaders({
  realtimeUrl: "https://magnolia-realtime.example.workers.dev",
  turnstileScriptUrl: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
});
const header = (name: string) =>
  file
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.toLowerCase().startsWith(`${name.toLowerCase()}:`))
    ?.slice(name.length + 1)
    .trim();
const csp = () =>
  Object.fromEntries(
    (header("Content-Security-Policy") ?? "")
      .split(";")
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [k, ...v] = d.split(/\s+/);
        return [k!, v];
      }),
  ) as Record<string, string[]>;

describe("#44 P3: security headers on every page", () => {
  it("apply to every page (/*)", () => {
    expect(file.split("\n")[0]!.trim()).toBe("/*");
  });

  it("nobody can put Magnolia in a frame", () => {
    expect(csp()["frame-ancestors"]).toEqual(["'none'"]);
  });

  it("scripts only from us and Cloudflare's bot check; no plugins; the bot check may show its frame", () => {
    expect(csp()["script-src"]).toEqual(
      expect.arrayContaining(["'self'", "https://challenges.cloudflare.com"]),
    );
    expect(csp()["script-src"]).not.toContain("*");
    expect(csp()["object-src"]).toEqual(["'none'"]);
    expect(csp()["frame-src"]).toEqual(["https://challenges.cloudflare.com"]);
    expect(csp()["default-src"]).toEqual(["'self'"]);
  });

  it("talks only to our own realtime server (https and wss) and the bot check", () => {
    expect(csp()["connect-src"]).toEqual(
      expect.arrayContaining([
        "'self'",
        "https://magnolia-realtime.example.workers.dev",
        "wss://magnolia-realtime.example.workers.dev",
      ]),
    );
    expect(csp()["connect-src"]).not.toContain("*");
  });

  it("photos and the camera work (blob: images and media)", () => {
    expect(csp()["img-src"]).toEqual(expect.arrayContaining(["'self'", "blob:", "data:"]));
    expect(csp()["media-src"]).toEqual(expect.arrayContaining(["'self'", "blob:"]));
  });

  it("the room code in the address is never sent to another site (only our site's own address: review)", () => {
    expect(header("Referrer-Policy")).toBe("strict-origin");
  });

  it("the camera and mic only on our own pages; nothing else", () => {
    const p = header("Permissions-Policy") ?? "";
    expect(p).toContain("camera=(self)");
    expect(p).toContain("microphone=(self)");
    expect(p).toContain("geolocation=()");
  });

  it("no guessing file types", () => {
    expect(header("X-Content-Type-Options")).toBe("nosniff");
  });

  it("the browser tests' local addresses work too (http/ws on 127.0.0.1)", () => {
    const local = securityHeaders({
      realtimeUrl: "http://127.0.0.1:8788",
      turnstileScriptUrl: "http://127.0.0.1:3199/turnstile.js",
    });
    expect(local).toContain("http://127.0.0.1:8788");
    expect(local).toContain("ws://127.0.0.1:8788");
    expect(local).toContain("http://127.0.0.1:3199");
  });
});
