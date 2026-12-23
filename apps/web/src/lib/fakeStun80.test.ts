import { createSocket } from "node:dgram";
import { afterEach, describe, expect, it, vi } from "vitest";
import { bindingResponse, startFakeStun } from "../../e2e/fake-stun-server.mjs";

/**
 * #80: the browser tests' local STUN stand-in (e2e/fake-stun-server.mjs): it answers a STUN Binding request with the
 * address it came from (RFC 5389's XOR-MAPPED-ADDRESS), on 127.0.0.1 only, and ignores anything else.
 */
const COOKIE = 0x2112a442;
function request(type = 0x0001, cookie = COOKIE, extra = Buffer.alloc(0)) {
  const b = Buffer.alloc(20);
  b.writeUInt16BE(type, 0);
  b.writeUInt16BE(extra.length, 2);
  b.writeUInt32BE(cookie, 4);
  Buffer.from("0123456789ab").copy(b, 8);
  return Buffer.concat([b, extra]);
}

describe("a Binding request gets the sender's own address back", () => {
  it("a success response (0x0101) with the same transaction and XOR-MAPPED-ADDRESS 10.1.2.3:54321", () => {
    const res = bindingResponse(request(), "10.1.2.3", 54321)!;
    expect(res.readUInt16BE(0)).toBe(0x0101);
    expect(res.readUInt16BE(2)).toBe(12);
    expect(res.readUInt32BE(4)).toBe(COOKIE);
    expect(res.subarray(8, 20).toString()).toBe("0123456789ab");
    expect(res.readUInt16BE(20)).toBe(0x0020);
    expect(res.readUInt16BE(22)).toBe(8);
    expect(res[25]).toBe(0x01);
    expect(res.readUInt16BE(26) ^ 0x2112).toBe(54321);
    const ip = res.readUInt32BE(28) ^ COOKIE;
    expect([ip >>> 24, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255]).toEqual([10, 1, 2, 3]);
  });

  it.each([
    ["too short", Buffer.alloc(19)],
    ["not a Binding request (an indication)", request(0x0011)],
    ["a response, not a request", request(0x0101)],
    ["no magic cookie (an old RFC 3489 request)", request(0x0001, 0)],
    ["a length that doesn't match", Buffer.concat([request(), Buffer.alloc(3)])],
    ["the top two bits set (not STUN)", request(0xc001)],
  ])("ignores %s", (_what, buf) => {
    expect(bindingResponse(buf, "10.1.2.3", 54321)).toBeNull();
  });

  it("an IPv6 sender gets nothing (the tests are IPv4 loopback only)", () => {
    expect(bindingResponse(request(), "::1", 5000)).toBeNull();
  });
});

describe("the server: 127.0.0.1 only, and it counts what it answered", () => {
  let stop: (() => Promise<void>) | null = null;
  afterEach(async () => {
    await stop?.();
    stop = null;
  });

  it("listens on 127.0.0.1 (UDP for STUN, TCP for its health and count), answers, and counts", async () => {
    const server = await startFakeStun(0);
    stop = server.stop;
    expect(server.udpAddress()).toEqual({ address: "127.0.0.1", port: server.port });
    expect(server.httpAddress()).toEqual({ address: "127.0.0.1", port: server.port });
    const sock = createSocket("udp4");
    const reply = await new Promise<Buffer>((resolve) => {
      sock.on("message", (m) => resolve(m));
      sock.send(request(), server.port, "127.0.0.1");
    });
    sock.close();
    expect(reply.readUInt16BE(0)).toBe(0x0101);
    const count = await fetch(`http://127.0.0.1:${server.port}/count`).then((r) => r.json());
    expect(count).toEqual({ bindings: 1 });
    expect((await fetch(`http://127.0.0.1:${server.port}/health`)).status).toBe(200);
    expect((await fetch(`http://127.0.0.1:${server.port}/other`)).status).toBe(404);
  });

  it("#80 (review): a socket error after it started is logged, and it keeps answering (two in a row)", async () => {
    const server = await startFakeStun(0);
    stop = server.stop;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const s of [server.sockets.udp, server.sockets.http]) {
      s.emit("error", new Error("one"));
      s.emit("error", new Error("two"));
    }
    expect(logged).toHaveBeenCalledTimes(4);
    const sock = createSocket("udp4");
    const reply = await new Promise<Buffer>((resolve) => {
      sock.on("message", (m) => resolve(m));
      sock.send(request(), server.port, "127.0.0.1");
    });
    sock.close();
    expect(reply.readUInt16BE(0)).toBe(0x0101);
    expect((await fetch(`http://127.0.0.1:${server.port}/health`)).status).toBe(200);
  });
});
