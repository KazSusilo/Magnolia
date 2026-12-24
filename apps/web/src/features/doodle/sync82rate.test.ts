import { deflateRawSync } from "node:zlib";
import {
  LIMITS,
  encodeAreaRaw,
  encodeDoodleMessage,
  encodePoints,
  squeezedFormat,
  WHITE_PAPER,
  type DoodleAction,
  type HeavyAction,
} from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pump, world } from "@/test/doodleSyncWorld";
import { fakeChannelPair, fakePng } from "@/test/fakeDoodle";

/**
 * #82, the owner (2026-12-23): a partner's pixel-area actions (fills, cuts and moves: each one reads an area on your
 * screen) go on your page at most 5 a second, after a burst of 5 at once (a token bucket). More wait, in order, and go
 * on as the budget allows: nothing is dropped, cut off or put out of order. What waits is at most 300 actions and
 * 8 MiB (the offline limits); past that, the oldest goes on at once. Your own actions never wait.
 * (Tests written before the code.)
 */

const KIB = 1024;
const T0 = new Date("2026-12-23T12:00:00Z").getTime();
const PAGE = 7;

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
});

/**
 * A crafted slow-to-read area: a checkerboard's counts, squeezed (a few KB). The whole page's is the slowest we could
 * make (~36 ms a read here); this is its top quarter, so the test stays quick under coverage on CI.
 */
function checkerboard(): Uint8Array {
  const m = new Uint8Array(1600 * 1200);
  for (let i = 0; i < m.length / 4; i++) m[i] = (i + Math.floor(i / 1600)) & 1;
  const runs = encodeAreaRaw(m).runs;
  return Uint8Array.from([squeezedFormat(runs[0]!), ...deflateRawSync(runs.subarray(1))]);
}
/** A small box of pixels as an area (its counts; made once for each place, as making one reads the whole page). */
const smalls = new Map<number, Uint8Array>();
function small(x0 = 10): Uint8Array {
  let b = smalls.get(x0);
  if (!b) {
    const m = new Uint8Array(1600 * 1200);
    for (let y = 10; y < 20; y++) m.fill(1, y * 1600 + x0, y * 1600 + x0 + 20);
    b = encodeAreaRaw(m).runs;
    smalls.set(x0, b);
  }
  return b;
}
const fill = (bin: Uint8Array): HeavyAction => ({
  k: "fill",
  colour: "#ffd43b",
  under: true,
  area: bin.byteLength,
  bin,
});
const cut = (bin: Uint8Array): HeavyAction => ({ k: "cut", area: bin.byteLength, bin });
const stroke = (x: number): DoodleAction => ({
  k: "stroke",
  tool: "brush",
  colour: "#2f62d6",
  size: 18,
  pts: encodePoints([[x, 0.5]]),
});

/** The host, with its guest played by hand. `counted`: send the pointer first, so the catch-up's free burst is over. */
async function hostFacing(counted = true) {
  const w = world();
  const [h] = w.open();
  await pump();
  const send = (d: string | Uint8Array) =>
    h.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
  const act = (id: number, a: DoodleAction) => {
    send(encodeDoodleMessage({ t: "act", p: PAGE, id, by: "guest", a }));
    const bin = "bin" in a ? a.bin : undefined;
    if (bin)
      for (let at = 0; at < bin.byteLength; at += 16 * KIB) send(bin.subarray(at, at + 16 * KIB));
  };
  if (counted) send(encodeDoodleMessage({ t: "pt", p: PAGE, away: true }));
  // (What's gone on the page: the host numbers each one and sends its number back, in order.)
  const ids = () =>
    h.texts.flatMap((m) => {
      const id = m.id as number;
      return m.t === "num" && (id > 9000 || id === 1) ? [id] : [];
    });
  return { w, h, act, ids, send };
}

// (Generous: these send hundreds of actions through two real syncs, slower under coverage.)
describe(
  "#82 the owner: a partner's fills, cuts and moves go on at most 5 a second",
  { timeout: 60_000 },
  () => {
    it("the limit is in LIMITS: 5 a second, a burst of 5", () => {
      expect(LIMITS.doodlePartnerAreasPerSecond).toBe(5);
      expect(LIMITS.doodlePartnerAreaBurst).toBe(5);
    });

    it("attack: a crafted burst of 50 tiny fills (the slowest areas to read): 5 at once, then 5 a second; in order, and the last one lands", async () => {
      // (In the catch-up's free burst, so nothing else stops them.)
      const { w, act, ids } = await hostFacing(false);
      const bin = checkerboard();
      expect(bin.byteLength).toBeLessThan(8 * KIB);
      for (let i = 0; i < 50; i++) act(9001 + i, fill(bin));
      await pump(0);
      expect(ids()).toHaveLength(5);
      // (Evenly: one more every 200 ms, not 5 at the end of each second.)
      await pump(200);
      expect(ids()).toHaveLength(6);
      await pump(800);
      // (A second in: the burst and a second's 5.)
      const landed: number[] = [ids().length];
      for (let s = 1; s <= 10; s++) {
        await pump(1000);
        landed.push(ids().length);
      }
      expect(landed[0]).toBe(10);
      for (let s = 1; s < landed.length; s++)
        expect(landed[s]! - landed[s - 1]!).toBeLessThanOrEqual(5);
      // Nothing dropped or out of order; and never cut off.
      expect(ids()).toEqual(Array.from({ length: 50 }, (_, i) => 9001 + i));
      expect(landed[8]).toBe(50);
      expect(w.host.sync.getView().cutOff).toBe(false);
      // So the screen reads at most 5 of these areas in any second after the first (10 in the first): each read is
      // what's slow (a whole-page checkerboard took ~36 ms here), so that's about 0.2 s of each second, whatever comes.
      expect(Math.max(...landed.slice(1).map((n, s) => n - landed[s]!))).toBe(5);
    });

    it("honest: fills at 4 a second for 20 seconds are never held back, each lands as it arrives", async () => {
      const { act, ids } = await hostFacing();
      for (let i = 0; i < 80; i++) {
        act(9001 + i, fill(small((i % 60) * 25)));
        await pump(0);
        expect(ids()).toHaveLength(i + 1);
        await pump(250);
      }
    });

    it("honest: your own fills never wait", async () => {
      const { w } = await hostFacing();
      for (let i = 0; i < 12; i++) expect(w.host.sync.pixels(fill(small(i * 30)))).toBe("ok");
      expect(w.host.sync.getView().entries).toHaveLength(12);
    });

    it("order: a line drawn after held fills waits behind them (never jumps ahead), then lands", async () => {
      const { act, ids } = await hostFacing(false);
      for (let i = 0; i < 8; i++) act(9001 + i, fill(small(i * 25)));
      act(9100, stroke(0.5));
      await pump(0);
      expect(ids()).toEqual([9001, 9002, 9003, 9004, 9005]);
      await pump(1000);
      expect(ids()).toEqual([9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008, 9100]);
    });

    it("cuts and moves count too; pictures and lines don't", async () => {
      const { act, ids } = await hostFacing(false);
      for (let i = 0; i < 5; i++) act(9001 + i, cut(small(i * 25)));
      act(9006, {
        k: "move",
        area: small(300).byteLength,
        x: 32_000,
        y: 9_600,
        w: 640,
        h: 320,
        rot: 0,
        bin: small(300),
      } as HeavyAction);
      await pump(0);
      expect(ids()).toHaveLength(5);
      // Pictures go straight on when nothing is waiting (the heavy allowance holds them: 2 MiB each).
      const p = await hostFacing(false);
      for (let i = 0; i < 8; i++) {
        const png = new Uint8Array(64);
        png.set([
          0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52,
        ]);
        new DataView(png.buffer).setUint32(16, 400);
        new DataView(png.buffer).setUint32(20, 300);
        png[40] = i;
        p.act(9001 + i, {
          k: "pic",
          img: 64,
          x: 25_600,
          y: 19_200,
          w: 640,
          h: 480,
          rot: 0,
          bin: png,
        });
      }
      await pump(0);
      expect(p.ids()).toHaveLength(8);
      // Lines go straight on when nothing is waiting.
      const s = await hostFacing(false);
      for (let i = 0; i < 30; i++) s.act(9001 + i, stroke(i / 40));
      await pump(0);
      expect(s.ids()).toHaveLength(30);
    });

    it("the guest keeps the host's numbered order too: held fills and the line after them, in seq order", async () => {
      const w = world();
      const [, g] = w.open();
      await pump();
      const send = (d: string | Uint8Array) =>
        g.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
      for (let i = 0; i < 7; i++) {
        const bin = small(i * 25);
        send(
          encodeDoodleMessage({
            t: "act",
            p: PAGE,
            id: 1 + i,
            by: "host",
            seq: 1 + i,
            a: fill(bin),
          }),
        );
        send(bin);
      }
      send(encodeDoodleMessage({ t: "act", p: PAGE, id: 8, by: "host", seq: 8, a: stroke(0.5) }));
      await pump(0);
      const seqs = () => w.guest.sync.getView().entries.map((e) => e.seq);
      expect(seqs()).toEqual([1, 2, 3, 4, 5]);
      await pump(1000);
      expect(seqs()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it("the guest: a number for my own action waits behind the host's held fills (the numbered list has no gaps)", async () => {
      const w = world();
      const [, g] = w.open();
      await pump();
      const send = (d: string | Uint8Array) =>
        g.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
      // (My own line, waiting for the host's number: the hand-played host sends its fills, then that number.)
      w.guest.sync.startStroke("brush", "#2f62d6", 18, [0.5, 0.5]);
      w.guest.sync.endStroke();
      for (let i = 0; i < 7; i++) {
        const bin = small(i * 25);
        send(
          encodeDoodleMessage({
            t: "act",
            p: PAGE,
            id: 1 + i,
            by: "host",
            seq: 1 + i,
            a: fill(bin),
          }),
        );
        send(bin);
      }
      send(encodeDoodleMessage({ t: "num", p: PAGE, id: 5000, seq: 8 }));
      await pump(0);
      const seqs = () => w.guest.sync.getView().entries.map((e) => `${e.seq}:${e.by}`);
      expect(seqs()).toEqual(["1:host", "2:host", "3:host", "4:host", "5:host", "null:guest"]);
      await pump(1000);
      expect(seqs()).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `${n}:host`).concat("8:guest"));
    });

    it("full: at most 300 wait; past that the oldest goes on at once (memory stays bounded, nothing dropped)", async () => {
      const { w, act, ids } = await hostFacing(false);
      // (The catch-up's free burst: 300 actions.)
      for (let i = 0; i < 300; i++) act(9001 + i, fill(small((i % 60) * 25)));
      await pump(0);
      expect(ids()).toHaveLength(5);
      await pump(1000);
      expect(ids()).toHaveLength(10);
      // 20 more (counted now, 20 a second is allowed): 310 would wait, so the 10 oldest go on at once.
      act(1, stroke(0.1)); // (nothing free left: this ends it)
      for (let i = 0; i < 19; i++) act(9301 + i, fill(small(i * 25)));
      await pump(0);
      expect(ids()).toHaveLength(320 - LIMITS.doodleWaitingActions);
      expect(w.host.sync.getView().cutOff).toBe(false);
      // And the rest still land, in order.
      await pump(70_000);
      expect(ids()).toHaveLength(320);
      expect(ids().slice(0, 300)).toEqual(Array.from({ length: 300 }, (_, i) => 9001 + i));
    });

    it("full: at most 8 MiB of pixels wait; past that the oldest goes on at once", async () => {
      const { act, ids } = await hostFacing(false);
      // A whole-page mask is 240,001 bytes: 34 of them fit in 8 MiB.
      const big = encodeAreaRaw(new Uint8Array(1600 * 1200).fill(1)).mask;
      for (let i = 0; i < 45; i++) act(9001 + i, fill(big));
      await pump(0);
      const fit = Math.floor(LIMITS.doodleWaitingHeavyBytes / big.byteLength);
      expect(ids()).toHaveLength(45 - fit);
    });

    it("a whole page behind held fills waits its turn too", async () => {
      const w = world();
      await pump();
      const [h] = fakeChannelPair();
      w.host.conn.set({ status: "connected", channel: h as unknown as RTCDataChannel });
      await pump();
      const send = (d: string | Uint8Array) =>
        h.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
      send(encodeDoodleMessage({ t: "hello", p: PAGE, have: 300, caught: true }));
      for (let i = 0; i < 7; i++) {
        const bin = small(i * 25);
        send(
          encodeDoodleMessage({
            t: "act",
            p: PAGE,
            id: 9001 + i,
            by: "guest",
            seq: 1 + i,
            a: fill(bin),
          }),
        );
        send(bin);
      }
      const page = new Uint8Array(await fakePng("[]".padEnd(20 * KIB - 33, " ")).arrayBuffer());
      for (let k = 0; k < 2; k++) {
        send(
          encodeDoodleMessage({
            t: "page",
            p: PAGE,
            seq: 300,
            size: page.byteLength,
            paper: WHITE_PAPER,
          }),
        );
        for (let at = 0; at < page.byteLength; at += 16 * KIB)
          send(page.subarray(at, at + 16 * KIB));
      }
      const keys = new Set<number>();
      w.host.sync.subscribe(() => keys.add(w.host.sync.getView().baseKey));
      const before = w.host.sync.getView().baseKey;
      await pump(0);
      expect(w.host.sync.getView().base).toBeNull();
      await pump(1000);
      expect(w.host.sync.getView().base).not.toBeNull();
      keys.delete(before);
      expect(keys.size).toBe(1);
    });

    it("a reconnect: what was waiting comes again with the catch-up (nothing lost)", async () => {
      const w = world();
      w.open();
      await pump();
      for (let i = 0; i < 12; i++) w.guest.sync.pixels(fill(small(i * 25)));
      await pump(0);
      w.close();
      await pump();
      w.open();
      await pump(5000);
      expect(w.host.sync.getView().entries).toHaveLength(12);
      expect(w.guest.sync.getView().entries.map((e) => e.seq)).toEqual(
        w.host.sync.getView().entries.map((e) => e.seq),
      );
    });
  },
);

describe("#83 review M1: a partner's asks waiting behind its fills", { timeout: 60_000 }, () => {
  it("counted as they arrive (1.1 s apart), not all at once when the fills let them through: never cut off, the newest shows", async () => {
    const { w, act, send } = await hostFacing();
    const ask = (id: number, what: { k: "clear" } | { k: "paper"; paper: typeof WHITE_PAPER }) =>
      send(encodeDoodleMessage({ t: "ask", p: PAGE, id, what }));
    // 30 fills: 5 at once, then 5 a second, so what comes after them waits about 5 s.
    for (let i = 0; i < 30; i++) act(9001 + i, fill(small(10 + i * 30)));
    ask(70, { k: "paper", paper: { tone: "night", pattern: "blank" } });
    await pump(1100);
    ask(71, { k: "paper", paper: { tone: "night", pattern: "grid" } });
    await pump(1100);
    ask(72, { k: "clear" });
    for (let s = 0; s < 8; s++) await pump(1000);
    const v = w.host.sync.getView();
    expect(v.cutOff).toBe(false);
    expect(v.requests.paper.theirs).toEqual({ tone: "night", pattern: "grid" });
    expect(v.requests.clear.theirs).toBe(true);
  });
});
