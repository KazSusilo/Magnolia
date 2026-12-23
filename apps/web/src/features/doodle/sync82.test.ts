import {
  DOODLE_W,
  POINT_SCALE,
  WHITE_PAPER,
  encodeAreaRaw,
  encodeDoodleMessage,
  type DoodleAction,
  type HeavyAction,
} from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pump, world, type Side } from "@/test/doodleSyncWorld";
import { fakeChannelPair, fakePng, type FakeChannel } from "@/test/fakeDoodle";

/**
 * #82 (docs/specs/82-doodle-pixels.md "How the pixels travel", P12's heavy allowance, P19, P20): the pixel actions
 * between two real DoodleSyncs. The heavy part travels as bytes straight after its message, in 16 KiB pieces, and
 * exactly that many must come next; your own screen draws from the same bytes your partner gets. The heavy
 * allowance: 4 MiB at once, then 1 MiB a minute, counted when you make the action (on or off line): over it, nothing
 * happens ("busy": the toast). Your partner's browser counts what arrives; past twice it, the drawing is cut off.
 * The catch-up's burst carries its pixels free (the kept tail, 16 MiB, and the waiting ones, at most 8 MiB).
 */

const KIB = 1024;
const MIB = 1024 * KIB;
const T0 = new Date("2026-12-23T12:00:00Z").getTime();
const PAGE = 7;

/** A PNG's first bytes, this size on the page, padded to `size` bytes (each picture different by `tag`). */
function png(size = 64, w = 400, h = 300, tag = 0): Uint8Array {
  const b = new Uint8Array(size);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  for (let i = 32; i < size; i += 997) b[i] = (i + tag) & 0xff;
  return b;
}
/** A box of pixels as an area (its counts). */
function area(x0 = 10, w = 20): Uint8Array {
  const m = new Uint8Array(1600 * 1200);
  for (let y = 10; y < 20; y++) m.fill(1, y * 1600 + x0, y * 1600 + x0 + w);
  return encodeAreaRaw(m).runs;
}
const place = { x: 25_600, y: 19_200, w: 22_528, h: 16_896, rot: 0 };
const fill = (bin = area()): HeavyAction => ({
  k: "fill",
  colour: "#ffd43b",
  under: true,
  area: bin.byteLength,
  bin,
});
const pic = (size = 64, tag = 0): HeavyAction => {
  const bin = png(size, 400, 300, tag);
  return { k: "pic", img: size, ...place, bin };
};
const binOf = (a: DoodleAction) => ("bin" in a ? a.bin : undefined);
const same = (a?: Uint8Array, b?: Uint8Array) =>
  !!a && !!b && a.byteLength === b.byteLength && a.every((v, i) => v === b[i]);
/** What a side sent, in order: "text:<t>" or "bytes:<n>". */
const wire = (ch: FakeChannel) =>
  ch.sent.map((d) =>
    typeof d === "string"
      ? `text:${(JSON.parse(d) as { t: string }).t}`
      : `bytes:${(d as ArrayBuffer).byteLength}`,
  );
const entries = (s: Side) => s.sync.getView().entries;
/** Bytes as the wire carries them: whole 16 KiB pieces, the last one shorter. */
function pieces(send: (d: Uint8Array) => void, bin: Uint8Array) {
  for (let at = 0; at < bin.byteLength; at += 16 * KIB) send(bin.subarray(at, at + 16 * KIB));
}

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
  });
  vi.setSystemTime(T0);
});
afterEach(() => {
  vi.useRealTimers();
});

async function connected() {
  const w = world();
  const chs = w.open();
  await pump();
  return { w, h: chs[0], g: chs[1] };
}

describe("#82 the pixels travel straight after their message", () => {
  it("P15: a fill arrives with exactly its bytes; your own screen draws the same bytes", async () => {
    const { w, h } = await connected();
    const a = fill();
    expect(w.host.sync.pixels(a)).toBe("ok");
    await pump();
    const theirs = entries(w.guest)[0]!.action;
    expect(theirs.k).toBe("fill");
    expect(same(binOf(theirs), a.bin)).toBe(true);
    expect(same(binOf(entries(w.host)[0]!.action), a.bin)).toBe(true);
    // The message, then its bytes, nothing in between.
    const sent = wire(h);
    const at = sent.indexOf("text:act");
    expect(sent[at + 1]).toBe(`bytes:${a.bin!.byteLength}`);
  });

  it("P19: a 2 MiB picture goes in 16 KiB pieces (128 of them) and arrives whole; the host sends back only its number", async () => {
    const { w, g, h } = await connected();
    const a = pic(2 * MIB);
    expect(w.guest.sync.pixels(a)).toBe("ok");
    await pump(500);
    const sent = wire(g);
    const at = sent.lastIndexOf("text:act");
    expect(sent.slice(at + 1, at + 129)).toEqual(Array(128).fill(`bytes:${16 * KIB}`));
    expect(sent.length).toBe(at + 129);
    for (const s of [w.host, w.guest]) expect(same(binOf(entries(s)[0]!.action), a.bin)).toBe(true);
    // (Never back to me: my own bytes are mine already.)
    expect(h.binaries).toHaveLength(0);
    expect(w.host.sync.getView().cutOff).toBe(false);
  });

  it("P7: both filling at once: both numbered, in the same order on both screens", async () => {
    const { w } = await connected();
    w.host.sync.pixels(fill(area(10)));
    w.guest.sync.pixels(fill(area(100)));
    await pump();
    const order = (s: Side) => entries(s).map((e) => `${e.seq}:${e.by}`);
    expect(order(w.host)).toEqual(order(w.guest));
    expect(order(w.host)).toHaveLength(2);
  });

  it("P8: undoing your picture takes it off both screens", async () => {
    const { w } = await connected();
    w.guest.sync.pixels(pic());
    await pump();
    w.guest.sync.undo();
    await pump();
    expect(entries(w.host)).toEqual([]);
    expect(entries(w.guest)).toEqual([]);
  });
});

describe("#82 P12 the heavy allowance: 4 MiB at once, then 1 MiB a minute (yours)", () => {
  it("two 2 MiB pictures at once are fine; a third is 'busy' and nothing happens; a minute later 1 MiB is fine", async () => {
    const { w, g } = await connected();
    expect(w.guest.sync.pixels(pic(2 * MIB, 1))).toBe("ok");
    expect(w.guest.sync.pixels(pic(2 * MIB, 2))).toBe("ok");
    expect(w.guest.sync.pixels(pic(64 * KIB, 3))).toBe("busy");
    // (Exactly a minute, nothing else: the allowance has 1 MiB again, not a byte more.)
    vi.advanceTimersByTime(60_000);
    expect(w.guest.sync.pixels(pic(MIB + 1, 4))).toBe("busy");
    expect(w.guest.sync.pixels(pic(MIB, 5))).toBe("ok");
    await pump(500);
    expect(entries(w.guest)).toHaveLength(3);
    const sentBytes = g.binaries.reduce((t, b) => t + b.byteLength, 0);
    expect(sentBytes).toBe(5 * MIB);
  });

  it("it counts off line too: away, the same 4 MiB then 1 MiB a minute", async () => {
    const w = world();
    expect(w.guest.sync.pixels(pic(2 * MIB, 1))).toBe("ok");
    expect(w.guest.sync.pixels(pic(2 * MIB, 2))).toBe("ok");
    expect(w.guest.sync.pixels(pic(64, 3))).toBe("busy");
  });

  it("at most 8 MiB of pixels wait while your partner is away: then 'full', and the tools wait", async () => {
    const w = world();
    for (let i = 0; i < 4; i++) {
      expect(w.guest.sync.pixels(pic(2 * MIB, i))).toBe("ok");
      await pump(120_000); // (the allowance comes back)
    }
    expect(w.guest.sync.pixels(fill())).toBe("full");
    expect(w.guest.sync.getView().pixelsFull).toBe(true);
    // Back together: they go (the catch-up's free burst carries them), and there's room again.
    w.open();
    await pump(2000);
    expect(entries(w.host)).toHaveLength(4);
    expect(w.host.sync.getView().cutOff).toBe(false);
    expect(w.guest.sync.getView().pixelsFull).toBe(false);
    expect(w.guest.sync.pixels(fill())).toBe("ok");
  });
});

describe("#82 attack: what arrives from a partner's browser", () => {
  /** The host's channel end, played by a hand-made guest (after the hellos). */
  async function hostFacing() {
    const { w, h } = await connected();
    const send = (d: string | Uint8Array) =>
      h.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
    const act = (id: number, a: DoodleAction) =>
      encodeDoodleMessage({ t: "act", p: PAGE, id, by: "guest", a });
    // (Its pointer ends the catch-up's free burst: from here on, what arrives is counted.)
    send(encodeDoodleMessage({ t: "pt", p: PAGE, away: true }));
    return { w, h, send, act };
  }

  it("bytes after their message are taken; the action is numbered and its number sent back", async () => {
    const { w, h, send, act } = await hostFacing();
    const a = fill();
    send(act(9001, a));
    send(a.bin!);
    await pump();
    expect(entries(w.host)).toHaveLength(1);
    expect(h.texts.some((m) => m.t === "num" && m.id === 9001)).toBe(true);
  });

  it("a message in the middle of an action's bytes: that action is dropped (and counted)", async () => {
    const { w, send, act } = await hostFacing();
    const a = fill();
    send(act(9001, a));
    send(a.bin!.subarray(0, 5));
    send(encodeDoodleMessage({ t: "pt", p: PAGE, away: true }));
    send(a.bin!.subarray(5));
    await pump();
    expect(entries(w.host)).toEqual([]);
    // (The rest of what came carries on as usual.)
    const b = fill(area(200));
    send(act(9002, b));
    send(b.bin!);
    await pump();
    expect(entries(w.host)).toHaveLength(1);
  });

  it("#82 threat review: empty or short pieces in the middle of an action's bytes break it (and count): never piled up", async () => {
    const { w, send, act } = await hostFacing();
    const a = pic(40 * KIB, 1);
    send(act(9001, a));
    // (Honest pieces are 16 KiB each but the last: an empty one, or a short one before the end, isn't.)
    send(new Uint8Array(0));
    send(a.bin!.subarray(0, 16 * KIB));
    send(a.bin!.subarray(16 * KIB, 32 * KIB));
    send(a.bin!.subarray(32 * KIB));
    await pump();
    expect(entries(w.host)).toEqual([]);
    const b = pic(40 * KIB, 2);
    send(act(9002, b));
    send(b.bin!.subarray(0, 100));
    send(b.bin!.subarray(100, 16 * KIB));
    await pump();
    expect(entries(w.host)).toEqual([]);
    // Many of them cut the drawing off (each one is counted), rather than being kept.
    for (let i = 0; i < 2000 && !w.host.sync.getView().cutOff; i++) {
      const c = pic(40 * KIB, 3 + i);
      send(act(9100 + i, c));
      send(new Uint8Array(0));
    }
    await pump();
    expect(w.host.sync.getView().cutOff).toBe(true);
  });

  it("an honest picture in 16 KiB pieces, its last one shorter, goes in", async () => {
    const { w, send, act } = await hostFacing();
    const a = pic(40 * KIB, 1);
    send(act(9001, a));
    for (let at = 0; at < a.bin!.byteLength; at += 16 * KIB)
      send(a.bin!.subarray(at, at + 16 * KIB));
    await pump();
    expect(entries(w.host)).toHaveLength(1);
  });

  it("more bytes than the message said: that action is dropped", async () => {
    const { w, send, act } = await hostFacing();
    const a = fill();
    send(act(9001, a));
    send(Uint8Array.from([...a.bin!, 0, 0]));
    await pump();
    expect(entries(w.host)).toEqual([]);
  });

  it("bytes that don't check out (an area that doesn't read, a picture over 1600 × 1200) do nothing", async () => {
    const { w, send, act } = await hostFacing();
    const bad = area();
    bad[0] = 0x07;
    send(act(9001, fill(bad)));
    send(bad);
    const big = png(64, 1601, 1200);
    send(act(9002, { k: "pic", img: 64, ...place, bin: big }));
    send(big);
    await pump();
    expect(entries(w.host)).toEqual([]);
  });

  it("the guest keeps the host's order when a host's pixels are broken: the next one still shows", async () => {
    const { w, g } = await connected();
    const send = (d: string | Uint8Array) =>
      g.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
    const act = (id: number, seq: number, a: DoodleAction) =>
      encodeDoodleMessage({ t: "act", p: PAGE, id, by: "host", seq, a });
    const a = fill();
    send(act(1, 1, a));
    send(a.bin!.subarray(0, 3));
    send(act(2, 2, fill(area(300))));
    send(area(300));
    await pump();
    expect(entries(w.guest).map((e) => e.seq)).toEqual([2]);
  });

  it("an announced size over the limits is refused before a byte is read", async () => {
    const { w, send } = await hostFacing();
    send(
      JSON.stringify({
        t: "act",
        p: PAGE,
        id: 9001,
        by: "guest",
        a: { k: "pic", img: 2 * MIB + 1, ...place },
      }),
    );
    await pump();
    expect(entries(w.host)).toEqual([]);
  });

  it("past twice the allowance (more than 8 MiB at once) the drawing is cut off", async () => {
    const { w, send, act } = await hostFacing();
    for (let i = 0; i < 5; i++) {
      const a = pic(2 * MIB, i);
      send(act(9001 + i, a));
      for (let at = 0; at < a.bin!.byteLength; at += 16 * KIB)
        send(a.bin!.subarray(at, at + 16 * KIB));
    }
    await pump();
    expect(w.host.sync.getView().cutOff).toBe(true);
    expect(entries(w.host)).toHaveLength(4);
  });

  it("the catch-up's burst carries at most 8 MiB of pixels free (nothing missed): then they're counted", async () => {
    const { w, h } = await connected();
    const send = (d: string | Uint8Array) =>
      h.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
    // (Still in the burst: no pointer or live stroke yet.) 8 MiB free, 8 more counted (twice 4): fine.
    for (let i = 0; i < 8; i++) {
      const a = pic(2 * MIB, i);
      send(encodeDoodleMessage({ t: "act", p: PAGE, id: 9001 + i, by: "guest", a }));
      pieces(send, a.bin!);
    }
    await pump();
    expect(w.host.sync.getView().cutOff).toBe(false);
    const a = pic(64 * KIB, 99);
    send(encodeDoodleMessage({ t: "act", p: PAGE, id: 9100, by: "guest", a }));
    pieces(send, a.bin!);
    await pump();
    expect(w.host.sync.getView().cutOff).toBe(true);
  });

  it("a hello saying I'm behind: the burst carries 24 MiB free (the tail's 16 and the waiting 8), then counting starts", async () => {
    // (Only the host is a real sync; the guest is played by hand, so its hello can say it has 300 and I have 0.)
    const w = world();
    await pump();
    const [h] = fakeChannelPair();
    w.host.conn.set({ status: "connected", channel: h as unknown as RTCDataChannel });
    await pump();
    const send = (d: string | Uint8Array) =>
      h.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
    send(encodeDoodleMessage({ t: "hello", p: PAGE, have: 300, caught: true }));
    // Its tail, numbered (it's ahead): 24 MiB of pixels free, then 8 MiB counted (twice the 4 MiB at once): fine.
    for (let i = 0; i < 16; i++) {
      const a = pic(2 * MIB, i);
      send(encodeDoodleMessage({ t: "act", p: PAGE, id: 9001 + i, by: "guest", seq: i + 1, a }));
      pieces(send, a.bin!);
    }
    await pump();
    expect(w.host.sync.getView().cutOff).toBe(false);
    expect(entries(w.host)).toHaveLength(16);
    const a = pic(64 * KIB, 99);
    send(encodeDoodleMessage({ t: "act", p: PAGE, id: 9100, by: "guest", seq: 17, a }));
    pieces(send, a.bin!);
    await pump();
    expect(w.host.sync.getView().cutOff).toBe(true);
  });

  it("an honest pace isn't cut off: 4 MiB, then 1 MiB a minute for ten minutes", async () => {
    const { w, send, act } = await hostFacing();
    for (let i = 0; i < 12; i++) {
      const a = pic(i < 2 ? 2 * MIB : MIB, i);
      send(act(9001 + i, a));
      pieces(send, a.bin!);
      await pump(i < 2 ? 0 : 60_000);
    }
    expect(w.host.sync.getView().cutOff).toBe(false);
    expect(entries(w.host)).toHaveLength(12);
  });

  it("pixels the screen couldn't draw (the engine says so) count toward the cut-off", async () => {
    const { w } = await connected();
    for (let i = 0; i < 41; i++) w.host.sync.badPixels();
    expect(w.host.sync.getView().cutOff).toBe(true);
  });
});

describe("#82 threat review: a whole page's bytes come in whole 16 KiB pieces too", () => {
  /** The host catching up from a hand-played guest that says it has 300: a whole page is what it waits for. */
  async function catchingHost() {
    const w = world();
    await pump();
    const [h] = fakeChannelPair();
    w.host.conn.set({ status: "connected", channel: h as unknown as RTCDataChannel });
    await pump();
    const send = (d: string | Uint8Array) =>
      h.receive(typeof d === "string" ? d : (d.slice().buffer as ArrayBuffer));
    send(encodeDoodleMessage({ t: "hello", p: PAGE, have: 300, caught: true }));
    // (A page the pretend engine can read: a 1600 × 1200 PNG header, then its list, padded to 40 KiB.)
    const page = new Uint8Array(await fakePng("[]".padEnd(40 * KIB - 33, " ")).arrayBuffer());
    const announce = () =>
      send(
        encodeDoodleMessage({
          t: "page",
          p: PAGE,
          seq: 300,
          size: page.byteLength,
          paper: WHITE_PAPER,
        }),
      );
    return { w, send, page, announce };
  }

  it("an honest page in 16 KiB pieces, its last one shorter, goes in", async () => {
    const { w, send, page, announce } = await catchingHost();
    announce();
    pieces(send, page);
    await pump();
    expect(w.host.sync.getView().base).not.toBeNull();
  });

  it("an empty or short piece breaks that page (it isn't used)", async () => {
    const { w, send, page, announce } = await catchingHost();
    announce();
    send(new Uint8Array(0));
    pieces(send, page);
    await pump();
    expect(w.host.sync.getView().base).toBeNull();
    announce();
    send(page.subarray(0, 100));
    send(page.subarray(100, 16 * KIB));
    pieces(send, page.subarray(16 * KIB));
    await pump();
    expect(w.host.sync.getView().base).toBeNull();
  });

  it("a flood of empty pieces is counted (cut off), never piled up", async () => {
    const { w, send, announce } = await catchingHost();
    announce();
    for (let i = 0; i < 3000 && !w.host.sync.getView().cutOff; i++) send(new Uint8Array(0));
    await pump();
    expect(w.host.sync.getView().cutOff).toBe(true);
  });
});

describe("#82 review: Redo of a pixel action is checked like a new one", () => {
  it("a 2 MiB picture undone and redone: the heavy allowance counts each redo ('busy' when used up); the host isn't cut off", async () => {
    const { w, g } = await connected();
    // (Its pointer moves: the catch-up's free burst is over, so the host counts everything from here.)
    w.guest.sync.pointer([0.5, 0.5], "#2f62d6", "brush");
    await pump();
    expect(w.guest.sync.pixels(pic(2 * MIB, 1))).toBe("ok");
    await pump(500);
    const results: string[] = [];
    for (let i = 0; i < 4; i++) {
      w.guest.sync.undo();
      await pump(500);
      results.push(w.guest.sync.redo());
      await pump(500);
    }
    expect(w.host.sync.getView().cutOff).toBe(false);
    // 4 MiB at once: the picture and one redo. The rest wait for the allowance (nothing happens).
    expect(results).toEqual(["ok", "busy", "busy", "busy"]);
    expect(g.binaries.reduce((t, b) => t + b.byteLength, 0)).toBe(4 * MIB);
    // Busy kept it on Redo: once the allowance is back, it goes.
    expect(w.guest.sync.getView().canRedo).toBe(true);
    await pump(120_000);
    expect(w.guest.sync.redo()).toBe("ok");
    await pump(500);
    expect(entries(w.host)).toHaveLength(1);
    expect(w.host.sync.getView().cutOff).toBe(false);
  });

  it("off line, a redo can't push the waiting pixels past 8 MiB: 'full', and the tools wait", async () => {
    const w = world();
    for (let i = 0; i < 4; i++) {
      expect(w.guest.sync.pixels(pic(2 * MIB, i))).toBe("ok");
      await pump(120_000);
    }
    w.guest.sync.undo();
    expect(w.guest.sync.redo()).toBe("full");
    expect(w.guest.sync.getView().pixelsFull).toBe(true);
    // Back together, everything that waited goes, within the cap; the host isn't cut off.
    w.open();
    await pump(2000);
    expect(w.host.sync.getView().cutOff).toBe(false);
    expect(entries(w.host)).toHaveLength(3);
  });

  it("a redo of a stroke is 'ok' (no pixels: nothing to count)", async () => {
    const { w } = await connected();
    w.guest.sync.startStroke("brush", "#2f62d6", 18, [0.5, 0.5]);
    w.guest.sync.endStroke();
    await pump();
    w.guest.sync.undo();
    await pump();
    expect(w.guest.sync.redo()).toBe("ok");
    await pump();
    expect(entries(w.host)).toHaveLength(1);
  });
});

describe("#82 review: a bug guard in pixels(): what my partner would refuse never goes", () => {
  it("a picture wider than 4 pages (w = 4 × 51,200 + 32): refused, nothing on either page, the allowance untouched", async () => {
    const { w, g } = await connected();
    const bad = { ...pic(2 * MIB, 1), w: 4 * DOODLE_W * POINT_SCALE + 32 } as HeavyAction;
    expect(w.guest.sync.pixels(bad)).not.toBe("ok");
    await pump();
    expect(entries(w.guest)).toEqual([]);
    expect(entries(w.host)).toEqual([]);
    expect(g.binaries).toHaveLength(0);
    // (Nothing was taken from the 4 MiB.)
    expect(w.guest.sync.pixels(pic(2 * MIB, 2))).toBe("ok");
    expect(w.guest.sync.pixels(pic(2 * MIB, 3))).toBe("ok");
  });

  it("bytes that aren't as many as the action says: refused", async () => {
    const { w } = await connected();
    const a = pic(64, 1);
    expect(w.guest.sync.pixels({ ...a, img: 65 } as HeavyAction)).not.toBe("ok");
    expect(entries(w.guest)).toEqual([]);
  });
});

describe("#82 P10, P20: the device copy keeps your waiting pixels", () => {
  it("a picture made while away survives a reload and arrives with exactly its bytes", async () => {
    const w = world();
    const a = pic(300 * KIB, 7);
    expect(w.guest.sync.pixels(a)).toBe("ok");
    await pump(1500); // (the copy is written at most once a second)
    w.reload("guest");
    await pump();
    w.open();
    await pump(1000);
    const got = entries(w.host).map((e) => e.action);
    expect(got).toHaveLength(1);
    expect(same(binOf(got[0]!), a.bin)).toBe(true);
  });
});
