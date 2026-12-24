import { env, runInDurableObject } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockTurnstile, roomWithHost, type PairRoom } from "./helpers";

/**
 * #83 Doodle goes live (tests written from docs/specs/83-doodle-live.md "Going live" and 80-doodle.md P28 before the
 * code): with no preview switch at all (the test servers' PREVIEW_ACTIVITIES is empty, vitest.config.ts), Doodle
 * (`draw`) is picked, started and rolled like any Co-op activity.
 */
beforeEach(() => {
  mockTurnstile(true);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
type Socket = PairRoom["host"];
type Booth = Extract<Socket["messages"][number], { type: "booth" }>["booth"];

async function until(who: Socket, ok: (b: Booth) => boolean): Promise<Booth> {
  for (;;) {
    const m = await who.next("booth");
    if (ok(m.booth)) return m.booth;
  }
}
/** The room's own setting for the preview switch (to show it's off, not switched on for this room). */
async function previewSetting(code: string): Promise<unknown> {
  return runInDurableObject(roomStub(code), (instance) => {
    return (instance as unknown as { env: Record<string, unknown> }).env.PREVIEW_ACTIVITIES;
  });
}
/** The room's next random number is `u` (in [0, 1)). */
const rigRandom = (u: number) =>
  vi
    .spyOn(crypto, "getRandomValues")
    .mockImplementation(((a: Uint32Array) => a.fill(Math.floor(u * 2 ** 32))) as never);
const pick = (activity: string) => ({ type: "set-activity", activity });
const ready = (activity: string) => ({ type: "set-ready", ready: true, layout: "4-cut", activity });

describe("#83: Doodle with no preview switch", () => {
  it("the switch is off in this room", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    expect(await previewSetting(room.code)).toBeFalsy();
  });

  it("picked by both, both Ready: straight into Doodle's page (draw), the Readys cleared", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("draw"));
    room.guest.send(pick("draw"));
    await until(room.host, (b) => b.picks.host === "draw" && b.picks.guest === "draw");
    room.host.send(ready("draw"));
    room.guest.send(ready("draw"));
    const b = await until(room.host, (x) => x.step === "draw");
    expect(b.activity).toBe("draw");
    expect(b.ready).toEqual({ host: false, guest: false });
    expect((b as unknown as { doodle: { screen: string } }).doodle.screen).toBe("draw");
  });

  it("negative: picking it is never refused now (no error)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.guest.send(pick("draw"));
    await until(room.host, (b) => b.picks.guest === "draw");
    expect(room.guest.messages.filter((m) => m.type === "error")).toEqual([]);
  });

  it("Random in Co-op from the Photobooth lands on Doodle (the only other Co-op one)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send({ type: "roll", tab: "make" });
    const b = await until(room.host, (x) => x.roll !== null);
    expect(b.roll!.activity).toBe("draw");
    expect(b.picks).toEqual({ host: "draw", guest: "draw" });
  });

  it("Random in All can land on it: the highest roll is the last live one, Doodle", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    rigRandom(0.999);
    room.host.send({ type: "roll" });
    const b = await until(room.host, (x) => x.roll !== null);
    expect(b.roll!.activity).toBe("draw");
  });

  it("negative: Random never lands on Word Chain, still Coming soon (Versus' highest roll is Stacked)", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    rigRandom(0.999);
    room.host.send({ type: "roll", tab: "play" });
    const b = await until(room.host, (x) => x.roll !== null);
    expect(b.roll!.activity).toBe("stacked");
  });

  it("from Doodle, Random in Co-op lands on the Photobooth", async () => {
    const room = await roomWithHost({ guest: true, lobby: true });
    room.host.send(pick("draw"));
    await until(room.host, (b) => b.picks.host === "draw");
    room.host.send({ type: "roll", tab: "make" });
    const b = await until(room.host, (x) => x.roll !== null);
    expect(b.roll!.activity).toBe("photobooth");
  });
});
