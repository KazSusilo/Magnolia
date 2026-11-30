import { exports } from "cloudflare:workers";
import { parseServerMessage, type ServerMessage } from "@magnolia/shared";
import { describe, expect, it } from "vitest";

const BASE = "http://realtime.test";

/** Opens a WebSocket into a room and collects every message the server sends. */
async function join(code: string) {
  const res = await exports.default.fetch(`${BASE}/rooms/${code}/ws`, {
    headers: { Upgrade: "websocket" },
  });
  expect(res.status).toBe(101);
  const ws = res.webSocket;
  if (!ws) throw new Error("No WebSocket on response");

  const messages: ServerMessage[] = [];
  const waiters: Array<() => void> = [];
  let closed: { code: number } | null = null;

  ws.addEventListener("message", (event) => {
    const msg = parseServerMessage(event.data);
    if (msg) messages.push(msg);
    waiters.splice(0).forEach((wake) => wake());
  });
  ws.addEventListener("close", (event) => {
    closed = { code: event.code };
    waiters.splice(0).forEach((wake) => wake());
  });
  ws.accept();

  return {
    ws,
    messages,
    get closed() {
      return closed;
    },
    /** Resolves once a message of the given type has arrived. */
    async next<T extends ServerMessage["type"]>(
      type: T,
    ): Promise<Extract<ServerMessage, { type: T }>> {
      for (;;) {
        const found = messages.find((m) => m.type === type);
        if (found) {
          messages.splice(messages.indexOf(found), 1);
          return found as Extract<ServerMessage, { type: T }>;
        }
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
  };
}

describe("routing", () => {
  it("reports health", async () => {
    const res = await exports.default.fetch(`${BASE}/health`);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("rejects invalid room codes", async () => {
    const res = await exports.default.fetch(`${BASE}/rooms/NOPE0/ws`, {
      headers: { Upgrade: "websocket" },
    });
    expect(res.status).toBe(400);
  });

  it("requires a WebSocket upgrade", async () => {
    const res = await exports.default.fetch(`${BASE}/rooms/ABCDEF/ws`);
    expect(res.status).toBe(426);
  });

  it("returns 404 for unknown paths", async () => {
    const res = await exports.default.fetch(`${BASE}/nope`);
    expect(res.status).toBe(404);
  });
});

describe("room", () => {
  it("assigns host then guest and notifies the host", async () => {
    const host = await join("HHHGGG");
    expect(await host.next("welcome")).toMatchObject({ role: "host", participantCount: 1 });

    const guest = await join("hhh-ggg"); // same room, typed differently
    expect(await guest.next("welcome")).toMatchObject({ role: "guest", participantCount: 2 });
    expect(await host.next("peer-joined")).toMatchObject({ participantCount: 2 });
  });

  it("turns away a third person", async () => {
    await join("FULLRM");
    await join("FULLRM");
    const third = await join("FULLRM");
    expect(await third.next("error")).toMatchObject({ code: "room-full" });
  });

  it("tells the remaining person when their partner leaves", async () => {
    const host = await join("LEAVES");
    await host.next("welcome");
    const guest = await join("LEAVES");
    await guest.next("welcome");

    guest.ws.send(JSON.stringify({ type: "leave" }));
    expect(await host.next("peer-left")).toMatchObject({ participantCount: 1 });
  });

  it("rejects malformed and oversized messages", async () => {
    const client = await join("BADMSG");
    await client.next("welcome");

    client.ws.send("not json");
    expect(await client.next("error")).toMatchObject({ code: "bad-message" });

    client.ws.send("x".repeat(17 * 1024));
    expect(await client.next("error")).toMatchObject({ code: "bad-message" });
  });
});
