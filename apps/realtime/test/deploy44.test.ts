import { env } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import wranglerText from "../wrangler.jsonc?raw";
import { SITEVERIFY_URL, verifyTurnstile } from "../src/turnstile";
import {
  ORIGIN,
  call,
  callWith,
  createRoom,
  mockTurnstile,
  newIp,
  newRoom,
  person,
  realLimits,
} from "./helpers";

/** #44: going live (tests written from docs/specs/44-deploy.md before the code). */
afterEach(() => {
  vi.restoreAllMocks();
});

/** The server's settings file (JSON with comments and trailing commas). */
const wrangler = JSON.parse(
  wranglerText.replace(/^\s*\/\/.*$/gm, "").replace(/,(\s*[}\]])/g, "$1"),
) as {
  workers_dev?: boolean;
  preview_urls?: boolean;
  observability?: { enabled?: boolean; logs?: { enabled?: boolean; invocation_logs?: boolean } };
  ratelimits?: Array<{ name: string; simple: { limit: number; period: number } }>;
};

/**
 * The flood limits count per clock minute (Cloudflare's, and the local stand-in's, windows start at :00). A test that
 * crosses :00 sees the count start again, so the "one over" request would pass (it failed CI once, 2026-12-13). Start
 * such a test early enough in a minute to finish inside it.
 */
async function freshMinute(needMs: number): Promise<void> {
  const left = 60_000 - (Date.now() % 60_000);
  if (left < needMs) await new Promise((r) => setTimeout(r, left + 250));
}

describe("#44 P4: no extra addresses, no addresses in logs", () => {
  it("keeps its workers.dev address but has no per-version preview addresses", () => {
    expect(wrangler.workers_dev).toBe(true);
    expect(wrangler.preview_urls).toBe(false);
  });

  it("Workers Logs keep our own lines, not the per-request ones (which hold full addresses)", () => {
    expect(wrangler.observability?.enabled).toBe(true);
    expect(wrangler.observability?.logs?.enabled).toBe(true);
    expect(wrangler.observability?.logs?.invocation_logs).toBe(false);
  });
});

describe("#44 P5: a flood is refused before it reaches anything that costs", () => {
  it("is set at 60 requests a minute per address (#48 P3; was 300)", () => {
    const flood = wrangler.ratelimits?.find((r) => r.name === "FLOOD");
    expect(flood?.simple).toEqual({ limit: 60, period: 60 });
  });

  it("the 61st request in a minute from one address is refused at once; another address is fine", async () => {
    await freshMinute(20_000);
    const ip = newIp();
    const flood = realLimits("FLOOD", "FLOOD_WIDE");
    // (Badly formed checks: answered without touching any counter object, so this is cheap to test.)
    for (let i = 0; i < 60; i++) {
      const res = await callWith(flood, "/rooms/ZZZZZZ/check", { ip, body: "{" });
      expect(res.status).toBe(400);
    }
    const res = await callWith(flood, "/rooms/ZZZZZZ/check", { ip, body: "{" });
    expect(res.status).toBe(429);
    expect(await res.json()).toMatchObject({ error: "too-many-requests" });
    expect((await callWith(flood, "/rooms/ZZZZZZ/check", { ip: newIp(), body: "{" })).status).toBe(
      400,
    );
  }, 120_000);

  it("the health check isn't counted (Cloudflare and our checks can always reach it)", async () => {
    const ip = newIp();
    const flood = realLimits("FLOOD", "FLOOD_WIDE");
    for (let i = 0; i < 65; i++) {
      expect((await callWith(flood, "/health", { ip, origin: null })).status).toBe(200);
    }
  }, 60_000);
});

describe("#44 P6: the bot check is checked properly (solved on our own site, for the right thing)", () => {
  const ours = { hostnames: ["127.0.0.1"], action: "create" };
  function reply(body: Record<string, unknown>) {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(body));
  }

  it("a pass from our own site, for the right action, is a pass", async () => {
    reply({ success: true, hostname: "127.0.0.1", action: "create" });
    expect(await verifyTurnstile("s", "t", "1.2.3.4", SITEVERIFY_URL, ours)).toBe(true);
  });

  it.each([
    ["another site", { success: true, hostname: "evil.example", action: "create" }],
    [
      "the other action (a join's pass used to create)",
      { success: true, hostname: "127.0.0.1", action: "join" },
    ],
    ["no hostname said", { success: true, action: "create" }],
  ])("a pass from %s is refused", async (_what, body) => {
    reply(body);
    expect(await verifyTurnstile("s", "t", "1.2.3.4", SITEVERIFY_URL, ours)).toBe(false);
  });

  it("creating a room with a pass solved on another site: refused", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === SITEVERIFY_URL) return Response.json({ success: true, hostname: "evil.example" });
      return fetch(input, init);
    });
    const res = await createRoom(person());
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "bot-check-failed" });
  });

  it("…and with a pass from our site (the tests' stand-in says 127.0.0.1), created", async () => {
    mockTurnstile(true);
    expect((await createRoom(person())).status).toBe(201);
    void newRoom;
    void ORIGIN;
    void env;
  });
});

beforeEach(() => {});

describe("#44 review: on your own machine with Cloudflare's test key, the hostname check is skipped", () => {
  it("pnpm dev (127.0.0.1, the test secret): a pass Cloudflare says was solved on example.com still works", async () => {
    const { default: worker } = await import("../src/index");
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url === SITEVERIFY_URL) return Response.json({ success: true, hostname: "example.com" });
      return fetch(input, init);
    });
    const who = person();
    const res = await worker.fetch(
      new Request("http://127.0.0.1:8787/rooms", {
        method: "POST",
        headers: { Origin: ORIGIN, "CF-Connecting-IP": who.ip, "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId: who.deviceId, turnstileToken: "t" }),
      }),
      { ...env, TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA" },
    );
    expect(res.status).toBe(201);
  });
});

describe("#44 review: IPv6 can't rotate around the flood limit", () => {
  it("is set at 300 a minute per IPv6 /48 (#48 P3; was 3,000)", () => {
    const wide = wrangler.ratelimits?.find((r) => r.name === "FLOOD_WIDE");
    expect(wide?.simple).toEqual({ limit: 300, period: 60 });
  });

  it("301 requests a minute from different /64s of one /48: the last is refused", async () => {
    await freshMinute(45_000);
    const p = `2001:db8:${Math.floor(Math.random() * 0xffff).toString(16)}`;
    const flood = realLimits("FLOOD", "FLOOD_WIDE");
    for (let i = 0; i < 300; i++) {
      const res = await callWith(flood, "/rooms/ZZZZZZ/check", {
        ip: `${p}:${(i % 0xffff).toString(16)}::1`,
        body: "{",
      });
      expect(res.status).toBe(400);
    }
    const res = await callWith(flood, "/rooms/ZZZZZZ/check", { ip: `${p}:ffff::1`, body: "{" });
    expect(res.status).toBe(429);
  }, 240_000);
});
