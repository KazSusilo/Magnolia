import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeDataChannel, channelPair, fakeJpeg } from "@/test/fakeDataChannel";
import { PhotoExchange, type ExchangeState } from "./photoExchange";

/**
 * #18 P1–P4: sending the photos straight to your partner over the direct channel (docs/specs/18-pick.md). Two
 * exchanges joined by a pretend channel play the two browsers; the attack tests play a bad partner by hand.
 *
 * On the wire: a text header `{"t":"photo","i":<photo>,"whose":"sender"|"receiver","size":<bytes>}`, then the
 * JPEG's bytes in binary pieces; and `{"t":"have","mine":[…],"theirs":[…]}` (what a browser already holds).
 */
const MB = 1024 * 1024;

/** The pretend decoder: the JPEG's last byte says its size (7: 960×1080, 9: 1920×1080, 8: 1921×1080, 0: broken). */
let decoding = 0;
let mostDecodingAtOnce = 0;
let decodes = 0;
async function decode(photo: Blob) {
  decodes++;
  decoding++;
  mostDecodingAtOnce = Math.max(mostDecodingAtOnce, decoding);
  await new Promise((r) => setTimeout(r, 1));
  decoding--;
  const bytes = new Uint8Array(await photo.arrayBuffer());
  const fill = bytes[bytes.length - 1];
  if (fill === 7) return { width: 960, height: 1080 };
  if (fill === 9) return { width: 1920, height: 1080 };
  if (fill === 8) return { width: 1921, height: 1080 };
  if (fill === 6) return { width: 1920, height: 1081 };
  return null;
}

type Got = Array<{ index: number; whose: "partner" | "you"; size: number }>;
const got = (b: { got: Got }) => b.got.map((g) => g.size);
function browser() {
  const got: Got = [];
  const ex = new PhotoExchange({
    decode,
    onPhoto: (index, whose, photo) => got.push({ index, whose, size: photo.size }),
  });
  return { ex, got };
}
const state = (s: Partial<ExchangeState> = {}): ExchangeState => ({
  taken: 0,
  counting: 0,
  mine: new Map(),
  theirs: new Map(),
  ...s,
});
/** Lets the pretend channel deliver everything (messages arrive in order, a little later). */
const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
const exchanges: PhotoExchange[] = [];
beforeEach(() => {
  decoding = 0;
  mostDecodingAtOnce = 0;
  decodes = 0;
});
afterEach(() => {
  for (const e of exchanges.splice(0)) e.destroy();
});
function pair() {
  const a = browser();
  const b = browser();
  exchanges.push(a.ex, b.ex);
  const [ca, cb] = channelPair();
  return { a, b, ca, cb, connect: () => (a.ex.attach(ca), b.ex.attach(cb)) };
}

describe("#18 P1: each photo is sent as it's taken", () => {
  it("once the room counts it, your half arrives at your partner's, whole", async () => {
    const { a, b, connect } = pair();
    connect();
    const photo = fakeJpeg(40_000); // (bigger than one piece)
    b.ex.update(state({ taken: 1, counting: 1 }));
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, photo]]) }));
    await flush();
    expect(b.got).toEqual([{ index: 0, whose: "partner", size: 40_000 }]);
  });

  it("boundary: not before the room counts it (still in the 1 s after its moment), then sent", async () => {
    const { a, b, connect } = pair();
    connect();
    b.ex.update(state({ taken: 0, counting: 1 }));
    a.ex.update(state({ taken: 0, counting: 1, mine: new Map([[0, fakeJpeg()]]) }));
    await flush();
    expect(b.got).toEqual([]);
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg()]]) }));
    await flush();
    expect(b.got.map((g) => g.index)).toEqual([0]);
  });

  it("a photo the room never counted (a stop within 1 s of it) is never sent", async () => {
    const { a, b, connect } = pair();
    connect();
    // (photo 1 was taken here, but the room dropped it: only photo 0 counts)
    a.ex.update(
      state({
        taken: 1,
        counting: 1,
        mine: new Map([
          [0, fakeJpeg()],
          [1, fakeJpeg()],
        ]),
      }),
    );
    b.ex.update(state({ taken: 1, counting: 1 }));
    await flush();
    expect(b.got.map((g) => g.index)).toEqual([0]);
  });

  it("each photo once per connection, even when the state is updated again and again", async () => {
    const { a, b, ca, connect } = pair();
    connect();
    b.ex.update(state({ taken: 2, counting: 2 }));
    await flush(); // (both have said what they hold)
    const mine = new Map([[0, fakeJpeg()]]);
    for (let i = 0; i < 5; i++) a.ex.update(state({ taken: 2, counting: 2, mine }));
    await flush();
    expect(b.got).toHaveLength(1);
    expect(ca.texts.filter((t) => t.t === "photo")).toHaveLength(1);
  });
});

describe("#18 P2: it always gets there", () => {
  it("taken while disconnected: sent when the channel is back", async () => {
    const { a, b, connect } = pair();
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg()]]) }));
    b.ex.update(state({ taken: 1, counting: 1 }));
    await flush();
    expect(b.got).toEqual([]);
    connect();
    await flush();
    expect(b.got.map((g) => g.index)).toEqual([0]);
  });

  it("a dropped connection mid-photo: sent again on the new one, and arrives once", async () => {
    const a = browser();
    const b = browser();
    exchanges.push(a.ex, b.ex);
    const [ca1, cb1] = channelPair();
    a.ex.attach(ca1);
    b.ex.attach(cb1);
    b.ex.update(state({ taken: 1, counting: 1 }));
    await flush();
    // The connection drops right after the header and the first piece (the rest never arrives).
    const realSend = ca1.send.bind(ca1);
    let sends = 0;
    ca1.send = (d) => {
      if (++sends > 2) return void ca1.close();
      realSend(d);
    };
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg(40_000)]]) }));
    await flush();
    expect(b.got).toEqual([]);
    const [ca2, cb2] = channelPair();
    a.ex.attach(ca2);
    b.ex.attach(cb2);
    await flush();
    expect(b.got).toEqual([{ index: 0, whose: "partner", size: 40_000 }]);
  });

  it("not sent again to a partner who already has it (saved before a reload)", async () => {
    const { a, b, ca, connect } = pair();
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg()]]) }));
    b.ex.update(state({ taken: 1, counting: 1, theirs: new Map([[0, fakeJpeg()]]) }));
    connect();
    await flush();
    expect(b.got).toEqual([]);
    expect(ca.texts.filter((t) => t.t === "photo")).toHaveLength(0);
  });
});

describe("#18 P3: your own halves sent back to you", () => {
  it("back on a new device: your partner's browser sends you the copies it received", async () => {
    const { a, b, connect } = pair();
    a.ex.update(state({ taken: 2, counting: 2 })); // (a cleared browser: nothing of mine)
    b.ex.update(
      state({
        taken: 2,
        counting: 2,
        mine: new Map([
          [0, fakeJpeg()],
          [1, fakeJpeg()],
        ]),
        theirs: new Map([
          [0, fakeJpeg(1234)],
          [1, fakeJpeg(2345)],
        ]),
      }),
    );
    connect();
    await flush();
    expect(a.got).toEqual(
      expect.arrayContaining([
        { index: 0, whose: "you", size: 1234 },
        { index: 1, whose: "you", size: 2345 },
        { index: 0, whose: "partner", size: 1000 },
        { index: 1, whose: "partner", size: 1000 },
      ]),
    );
    expect(b.got).toEqual([]); // (a had nothing to send)
  });

  it("not sent back if you still have it", async () => {
    const { a, b, cb, connect } = pair();
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg()]]) }));
    b.ex.update(state({ taken: 1, counting: 1, theirs: new Map([[0, fakeJpeg()]]) }));
    connect();
    await flush();
    expect(cb.texts.filter((t) => t.t === "photo")).toHaveLength(0);
  });
});

describe("#18 P4: only real photos, only from your partner (a bad partner, by hand)", () => {
  /** This browser, on a channel the test plays the partner's end of. Two photos count. */
  async function victim(over: Partial<ExchangeState> = {}) {
    const me = browser();
    exchanges.push(me.ex);
    const ch = new FakeDataChannel();
    me.ex.update(
      state({
        taken: 2,
        counting: 2,
        mine: new Map([
          [0, fakeJpeg()],
          [1, fakeJpeg()],
        ]),
        ...over,
      }),
    );
    me.ex.attach(ch);
    await flush();
    return { ...me, ch };
  }
  async function sendPhoto(
    ch: FakeDataChannel,
    i: number,
    photo: Blob,
    whose: "sender" | "receiver" = "sender",
    size = photo.size,
  ) {
    ch.receive(JSON.stringify({ t: "photo", i, whose, size }));
    const bytes = await photo.arrayBuffer();
    for (let at = 0; at < bytes.byteLength; at += 16 * 1024)
      ch.receive(bytes.slice(at, at + 16 * 1024));
    await flush();
  }

  it("a real photo for a counted photo: accepted", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 1, fakeJpeg());
    expect(got).toEqual([{ index: 1, whose: "partner", size: 1000 }]);
  });

  it("a photo the room didn't count (photo 3 of 2): dropped", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 2, fakeJpeg());
    expect(got).toEqual([]);
    expect(decodes).toBe(0); // (not even opened)
    expect(ch.readyState).toBe("open");
  });

  it("(review) a photo number no shoot has (-1, or 7 of at most 6): the channel is closed", async () => {
    for (const i of [-1, 6]) {
      const { ch, got } = await victim();
      await sendPhoto(ch, i, fakeJpeg());
      expect(got).toEqual([]);
      expect(ch.readyState).toBe("closed");
    }
  });

  it("a photo for the shoot still running counts (2 counted, 1 settled)", async () => {
    const { ch, got } = await victim({ taken: 1, counting: 2 });
    await sendPhoto(ch, 1, fakeJpeg());
    expect(got.map((g) => g.index)).toEqual([1]);
  });

  it("your own half 'sent back' when you have it: dropped (they can't replace your photo)", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 0, fakeJpeg(), "receiver");
    expect(got).toEqual([]);
  });

  it("exactly 2 MB: accepted; 2 MB and one byte: the channel is closed, nothing shown", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 0, fakeJpeg(2 * MB));
    expect(got).toEqual([{ index: 0, whose: "partner", size: 2 * MB }]);
    await sendPhoto(ch, 1, fakeJpeg(2 * MB + 1));
    expect(got).toHaveLength(1);
    expect(ch.readyState).toBe("closed");
  });

  it("more bytes than the header said: the channel is closed, the photo dropped", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 0, fakeJpeg(5000), "sender", 1000);
    expect(got).toEqual([]);
    expect(ch.readyState).toBe("closed");
  });

  it("bytes with no header first: the channel is closed", async () => {
    const { ch } = await victim();
    ch.receive(new ArrayBuffer(100));
    await flush();
    expect(ch.readyState).toBe("closed");
  });

  it("a third copy of the same photo: dropped, unread, and the channel closed (2 at most: one resend)", async () => {
    const { ch, got } = await victim();
    for (let n = 0; n < 2; n++) await sendPhoto(ch, 0, fakeJpeg(1000 + n));
    // (#48 P9: the second copy doesn't replace the first, and isn't even opened.)
    expect(got.map((g) => g.size)).toEqual([1000]);
    expect(decodes).toBe(1);
    await sendPhoto(ch, 0, fakeJpeg(1002));
    expect(got).toHaveLength(1);
    expect(decodes).toBe(1); // (never decoded)
    expect(ch.readyState).toBe("closed");
  });

  it("(review) a third copy on a NEW channel (the partner reconnects to try again): still refused", async () => {
    const me = browser();
    exchanges.push(me.ex);
    me.ex.update(state({ taken: 2, counting: 2, mine: new Map([[0, fakeJpeg()]]) }));
    for (let n = 0; n < 3; n++) {
      const ch = new FakeDataChannel();
      me.ex.attach(ch);
      await sendPhoto(ch, 1, fakeJpeg(1000 + n));
    }
    expect(got(me)).toEqual([1000]); // (#48 P9: the first copy is kept)
  });

  it("(review) photos are opened one at a time (a burst can't pile up decodes)", async () => {
    const { ch } = await victim({ taken: 2, counting: 2, mine: new Map() });
    ch.receive(JSON.stringify({ t: "photo", i: 0, whose: "sender", size: 1000 }));
    ch.receive(await fakeJpeg().arrayBuffer());
    ch.receive(JSON.stringify({ t: "photo", i: 1, whose: "sender", size: 1000 }));
    ch.receive(await fakeJpeg().arrayBuffer());
    await flush();
    expect(decodes).toBe(2);
    expect(mostDecodingAtOnce).toBe(1);
  });

  it("(review) a picture that says it's huge (30000×30000) is refused before it's opened", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 0, fakeJpeg(1000, 7, { width: 30000, height: 30000 }));
    await sendPhoto(ch, 1, fakeJpeg(1000, 7, { width: 1921, height: 1080 }));
    expect(got).toEqual([]);
    expect(decodes).toBe(0);
  });

  it("(review) a flood of 'have' messages closes the channel (a real one sends a few dozen)", async () => {
    const { ch } = await victim();
    for (let n = 0; n < 200; n++) {
      ch.receive(JSON.stringify({ t: "have", mine: n % 2 ? [0] : [], theirs: [] }));
    }
    await flush();
    expect(ch.readyState).toBe("closed");
  });

  it("(review) your own half 'sent back' for a photo still being taken (before it counts): dropped", async () => {
    // Photo 2 is being taken (counting 2, taken 1): your camera's photo is about to land.
    const { ch, got } = await victim({ taken: 1, counting: 2, mine: new Map([[0, fakeJpeg()]]) });
    await sendPhoto(ch, 1, fakeJpeg(), "receiver");
    expect(got).toEqual([]);
  });

  it("(review) your own half arriving back just as your own photo is saved: yours wins", async () => {
    const me = browser();
    exchanges.push(me.ex);
    const ch = new FakeDataChannel();
    me.ex.update(state({ taken: 2, counting: 2, mine: new Map([[0, fakeJpeg()]]) }));
    me.ex.attach(ch);
    ch.receive(JSON.stringify({ t: "photo", i: 1, whose: "receiver", size: 1000 }));
    ch.receive(await fakeJpeg().arrayBuffer());
    // (while it's being opened, your own photo 2 is saved)
    me.ex.update(
      state({
        taken: 2,
        counting: 2,
        mine: new Map([
          [0, fakeJpeg()],
          [1, fakeJpeg()],
        ]),
      }),
    );
    await flush();
    expect(me.got).toEqual([]);
  });

  it("not a JPEG, or one that doesn't open: dropped", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 0, new Blob([new Uint8Array(1000).fill(7)], { type: "image/png" }));
    await sendPhoto(ch, 1, fakeJpeg(1000, 0));
    // Everything a JPEG has except its start (FF D8): not a JPEG.
    const fake = new Uint8Array(await fakeJpeg().arrayBuffer());
    fake.set([0x89, 0x50], 0);
    await sendPhoto(ch, 1, new Blob([fake], { type: "image/jpeg" }));
    expect(got).toEqual([]);
  });

  it("1920×1080: accepted; 1921 wide or 1081 tall: dropped (as it says, and as it opens)", async () => {
    const { ch, got } = await victim({ taken: 3, counting: 3 });
    await sendPhoto(ch, 0, fakeJpeg(1000, 7, { width: 1921, height: 1080 }));
    await sendPhoto(ch, 1, fakeJpeg(1000, 7, { width: 1920, height: 1081 }));
    expect(got).toEqual([]);
    // (it says 960×1080, but opens bigger)
    await sendPhoto(ch, 2, fakeJpeg(1000, 8));
    expect(got).toEqual([]);
    await sendPhoto(ch, 2, fakeJpeg(1000, 9, { width: 1920, height: 1080 }));
    expect(got.map((g) => g.index)).toEqual([2]);
  });

  it("garbage text, an oversized or malformed header: ignored, nothing shown", async () => {
    const { ch, got } = await victim();
    ch.receive("not json");
    ch.receive(JSON.stringify({ t: "photo", i: "0", whose: "sender", size: 10 }));
    ch.receive(JSON.stringify({ t: "have", mine: Array(1000).fill(0), theirs: [] }));
    ch.receive("x".repeat(100_000));
    await flush();
    expect(got).toEqual([]);
  });

  it("photos already received are kept when the channel is closed for abuse", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 0, fakeJpeg());
    await sendPhoto(ch, 1, fakeJpeg(3 * MB));
    expect(ch.readyState).toBe("closed");
    expect(got.map((g) => g.index)).toEqual([0]);
  });

  it("nothing is sent over a channel after the exchange is destroyed (leaving the booth)", async () => {
    const { ex, ch } = await victim();
    const before = ch.sent.length;
    ex.destroy();
    ex.update(state({ taken: 2, counting: 2, mine: new Map([[0, fakeJpeg()]]) }));
    await flush();
    expect(ch.sent.length).toBe(before);
  });
});

describe("#18 P1: big photos don't overfill the channel", () => {
  it("waits for the channel to drain before sending more (pieces of at most 16 KB)", async () => {
    vi.useRealTimers();
    const me = browser();
    exchanges.push(me.ex);
    const ch = new FakeDataChannel();
    ch.bufferedAmount = 10 * MB; // (full)
    me.ex.attach(ch);
    ch.receive(JSON.stringify({ t: "have", mine: [], theirs: [] }));
    me.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg(100_000)]]) }));
    await flush();
    const binary = () => ch.sent.filter((m) => typeof m !== "string") as ArrayBuffer[];
    expect(binary().length).toBeLessThanOrEqual(1);
    ch.bufferedAmount = 0;
    ch.onbufferedamountlow?.();
    await flush();
    expect(binary().reduce((n, b) => n + b.byteLength, 0)).toBe(100_000);
    expect(Math.max(...binary().map((b) => b.byteLength))).toBeLessThanOrEqual(16 * 1024);
  });
});

describe("#18 P1 (review): a photo the room dropped, then taken again", () => {
  it("the new photo is sent, and replaces the old one at your partner's", async () => {
    const { a, b, connect } = pair();
    connect();
    b.ex.update(state({ taken: 1, counting: 1 }));
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg(1000)]]) }));
    await flush();
    expect(got(b)).toEqual([1000]);
    // A Stop 0.9 s after it: the room drops it, on both screens.
    a.ex.update(state({ taken: 0, counting: 0 }));
    b.ex.update(state({ taken: 0, counting: 0 }));
    await flush();
    // Continue: photo 1 again.
    b.ex.update(state({ taken: 1, counting: 1 }));
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg(1500)]]) }));
    await flush();
    expect(got(b)).toEqual([1000, 1500]);
  });

  it("a photo your partner dropped (it didn't open there) is sent once more", async () => {
    const a = browser();
    let fails = 1;
    const bGot: Got = [];
    const b = new PhotoExchange({
      decode: async (p) => (fails-- > 0 ? null : decode(p)),
      onPhoto: (index, whose, photo) => bGot.push({ index, whose, size: photo.size }),
    });
    exchanges.push(a.ex, b);
    const [ca, cb] = channelPair();
    a.ex.attach(ca);
    b.attach(cb);
    b.update(state({ taken: 1, counting: 1 }));
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg()]]) }));
    await flush();
    await flush();
    expect(bGot.map((g) => g.index)).toEqual([0]);
  });
});

describe("#18 P1 (review): sent once, even while it's still being opened", () => {
  it("four photos in a row arrive once each (a 'have' sent mid-way isn't a drop)", async () => {
    const { a, b, ca, connect } = pair();
    connect();
    b.ex.update(state({ taken: 4, counting: 4 }));
    await flush();
    a.ex.update(
      state({
        taken: 4,
        counting: 4,
        mine: new Map([0, 1, 2, 3].map((i) => [i, fakeJpeg(1000 + i)])),
      }),
    );
    await flush();
    await flush();
    expect(got(b).sort()).toEqual([1000, 1001, 1002, 1003]);
    expect(ca.texts.filter((t) => t.t === "photo")).toHaveLength(4);
  });
});

describe("#19 P10 (review): Go again, round after round on one connection", () => {
  /** Round `n`: photo 0, each side's own half, `size` bytes; both browsers starting over first. */
  async function round(a: ReturnType<typeof browser>, b: ReturnType<typeof browser>, size: number) {
    a.ex.reset();
    b.ex.reset();
    a.ex.update(state());
    b.ex.update(state());
    await flush();
    b.ex.update(state({ taken: 1, counting: 1 }));
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg(size)]]) }));
    await flush();
  }

  it("the new round's photo 0 is sent and arrives (what each held last round is forgotten)", async () => {
    const { a, b, ca, connect } = pair();
    connect();
    b.ex.update(state({ taken: 1, counting: 1 }));
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg(30_000)]]) }));
    await flush();
    expect(got(b)).toEqual([30_000]);
    await round(a, b, 31_000);
    expect(got(b)).toEqual([30_000, 31_000]);
    expect(ca.readyState).toBe("open");
  });

  /** This browser, with photo 0 counting, on a channel the test plays Sam's end of. */
  async function me() {
    const b = browser();
    exchanges.push(b.ex);
    const ch = new FakeDataChannel();
    b.ex.update(state({ taken: 1, counting: 1 }));
    b.ex.attach(ch);
    await flush();
    return { ...b, ch };
  }

  it("a photo still arriving when you go again is let through and dropped, not taken for an attack", async () => {
    const { ex, ch, got } = await me();
    const photo = await fakeJpeg(40_000).arrayBuffer();
    ch.receive(JSON.stringify({ t: "photo", i: 0, whose: "sender", size: photo.byteLength }));
    ch.receive(photo.slice(0, 16 * 1024));
    // Go again, mid-photo: the rest of it still arrives.
    ex.reset();
    ex.update(state());
    for (let at = 16 * 1024; at < photo.byteLength; at += 16 * 1024)
      ch.receive(photo.slice(at, at + 16 * 1024));
    await flush();
    expect(ch.readyState).toBe("open");
    expect(got).toEqual([]); // (the old round's photo isn't kept)
    // The new round's photo 0 is accepted.
    ex.update(state({ taken: 1, counting: 1 }));
    const next = await fakeJpeg(41_000).arrayBuffer();
    ch.receive(JSON.stringify({ t: "photo", i: 0, whose: "sender", size: next.byteLength }));
    for (let at = 0; at < next.byteLength; at += 16 * 1024)
      ch.receive(next.slice(at, at + 16 * 1024));
    await flush();
    expect(got.map((g) => g.size)).toEqual([41_000]);
  });

  it("the 'have' cap is per round: 80 in each of two rounds on one connection is fine", async () => {
    const { ex, ch } = await me();
    for (let n = 0; n < 80; n++) ch.receive(JSON.stringify({ t: "have", mine: [], theirs: [] }));
    await flush();
    ex.reset();
    ex.update(state());
    for (let n = 0; n < 80; n++) ch.receive(JSON.stringify({ t: "have", mine: [], theirs: [] }));
    await flush();
    expect(ch.readyState).toBe("open");
  });

  it("ten rounds on one connection: every round's photo arrives, the channel stays open", async () => {
    const { a, b, ca, connect } = pair();
    connect();
    for (let n = 0; n < 10; n++) await round(a, b, 20_000 + n);
    expect(got(b)).toEqual(Array.from({ length: 10 }, (_, n) => 20_000 + n));
    expect(ca.readyState).toBe("open");
  });
});

describe("#25 P9: someone new in your partner's seat (withhold)", () => {
  it("nothing is sent to them: not your halves, not copies of your partner's", async () => {
    const { a, b, connect } = pair();
    connect();
    b.ex.update(state({ taken: 2, counting: 2 }));
    a.ex.update(
      state({
        taken: 2,
        counting: 2,
        mine: new Map([[0, fakeJpeg()]]),
        theirs: new Map([[1, fakeJpeg(2000)]]),
        withhold: true,
      }),
    );
    await flush();
    expect(b.got).toEqual([]);
  });

  it("(review) the mark arriving while photos are queued or being sent: none of them goes", async () => {
    const { a, b, connect } = pair();
    connect();
    b.ex.update(state({ taken: 4, counting: 4 }));
    await flush();
    const mine = new Map([0, 1, 2, 3].map((i) => [i, fakeJpeg(40_000 + i)] as const));
    a.ex.update(state({ taken: 4, counting: 4, mine }));
    // (At once, before the first photo's bytes have been read: it's already on its way out of the queue.)
    a.ex.update(state({ taken: 4, counting: 4, mine, withhold: true }));
    await flush();
    expect(b.got).toEqual([]);
  });

  it("(review) nothing is accepted from them either: they can't replace your partner's halves on your card", async () => {
    const me = browser();
    exchanges.push(me.ex);
    const ch = new FakeDataChannel();
    me.ex.update(state({ taken: 2, counting: 2, withhold: true }));
    me.ex.attach(ch);
    await flush();
    ch.receive(JSON.stringify({ t: "photo", i: 1, whose: "sender", size: 1000 }));
    ch.receive(await fakeJpeg().arrayBuffer());
    ch.receive(JSON.stringify({ t: "photo", i: 0, whose: "receiver", size: 1000 }));
    ch.receive(await fakeJpeg().arrayBuffer());
    await flush();
    expect(me.got).toEqual([]);
  });

  it("a new round (reset, the mark cleared): photos go to whoever is there now", async () => {
    const { a, b, connect } = pair();
    connect();
    a.ex.update(state({ withhold: true }));
    a.ex.reset();
    b.ex.reset();
    b.ex.update(state({ taken: 1, counting: 1 }));
    a.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg()]]) }));
    await flush();
    expect(b.got).toHaveLength(1);
  });
});

describe("#42 P15: the photos don't take over the video code's close handler", () => {
  it("the video code's own 'closed' still runs once the photos use the channel, and is put back after", () => {
    const [ca] = channelPair();
    let videoSawClose = 0;
    ca.onclose = () => videoSawClose++;
    const original = ca.onclose;
    const { ex } = browser();
    ex.attach(ca);
    ca.onclose?.();
    expect(videoSawClose).toBe(1);
    ex.attach(null);
    expect(ca.onclose).toBe(original);
  });
});

describe("#48 P8: your photos aren't re-sent on every reconnect", () => {
  /** A partner's end played by hand: says it holds nothing; returns the photo headers this browser sent. */
  async function partnerSaysMissing(ex: PhotoExchange, cut = false) {
    const ch = new FakeDataChannel();
    if (cut) {
      // The connection drops right after the header and the first piece.
      const realSend = ch.send.bind(ch);
      let sends = 0;
      ch.send = (d) => {
        if (++sends > 2 && typeof d !== "string") return void ch.close();
        realSend(d);
      };
    }
    ex.attach(ch);
    ch.receive(JSON.stringify({ t: "have", mine: [], theirs: [], seen: 0 }));
    await flush();
    return ch.texts.filter((t) => t.t === "photo");
  }
  function sender() {
    const me = browser();
    exchanges.push(me.ex);
    me.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg(40_000)]]) }));
    return me;
  }

  it("a partner who says 'missing' on every new connection: at most 4 tries per photo in all (review)", async () => {
    const me = sender();
    let headers = 0;
    for (let n = 0; n < 8; n++) headers += (await partnerSaysMissing(me.ex)).length;
    expect(headers).toBe(4);
  });

  it("…and one that confirms each copy arrived (then says 'missing' again): 2 in all", async () => {
    const me = sender();
    const first = new FakeDataChannel();
    me.ex.attach(first);
    // "Finished with it" (seen) but still missing, as if it didn't open there: once more, then confirmed again.
    for (let seen = 0; seen <= 2; seen++) {
      first.receive(JSON.stringify({ t: "have", mine: [], theirs: [], seen }));
      await flush();
    }
    let headers = first.texts.filter((t) => t.t === "photo").length;
    for (let n = 0; n < 3; n++) headers += (await partnerSaysMissing(me.ex)).length;
    expect(headers).toBe(2);
  });

  it("(review) a copy handed to the connection but never confirmed (dropped while still buffered) doesn't count", async () => {
    const me = sender();
    // Two connections that take the whole photo but drop before the partner says it's arrived.
    for (let n = 0; n < 2; n++) {
      const ch = new FakeDataChannel();
      me.ex.attach(ch);
      ch.receive(JSON.stringify({ t: "have", mine: [], theirs: [], seen: 0 }));
      await flush();
      ch.close();
    }
    expect(await partnerSaysMissing(me.ex)).toHaveLength(1);
  });

  it("a send cut off halfway doesn't count: cut off twice, the photo is still sent (flaky Wi-Fi)", async () => {
    const me = sender();
    await partnerSaysMissing(me.ex, true);
    await partnerSaysMissing(me.ex, true);
    expect(await partnerSaysMissing(me.ex)).toHaveLength(1);
  });

  it("…and the partner's browser takes it: copies cut off halfway don't count against the 2 (P8)", async () => {
    const me = browser();
    exchanges.push(me.ex);
    me.ex.update(state({ taken: 2, counting: 2, mine: new Map([[0, fakeJpeg()]]) }));
    for (let n = 0; n < 2; n++) {
      const ch = new FakeDataChannel();
      me.ex.attach(ch);
      ch.receive(JSON.stringify({ t: "photo", i: 1, whose: "sender", size: 40_000 }));
      ch.receive((await fakeJpeg(40_000).arrayBuffer()).slice(0, 16 * 1024)); // …then the connection drops
      await flush();
    }
    const ch = new FakeDataChannel();
    me.ex.attach(ch);
    const photo = fakeJpeg(40_000);
    ch.receive(JSON.stringify({ t: "photo", i: 1, whose: "sender", size: photo.size }));
    const bytes = await photo.arrayBuffer();
    for (let at = 0; at < bytes.byteLength; at += 16 * 1024)
      ch.receive(bytes.slice(at, at + 16 * 1024));
    await flush();
    expect(got(me)).toEqual([40_000]);
    expect(ch.readyState).toBe("open");
  });

  it("a new round (Shoot again) starts the count again", async () => {
    const me = sender();
    for (let n = 0; n < 4; n++) await partnerSaysMissing(me.ex);
    me.ex.reset();
    me.ex.update(state({ taken: 1, counting: 1, mine: new Map([[0, fakeJpeg(41_000)]]) }));
    expect(await partnerSaysMissing(me.ex)).toHaveLength(1);
  });
});

describe("#48 P9: your partner can't swap a photo you already have", () => {
  async function me() {
    const b = browser();
    exchanges.push(b.ex);
    b.ex.update(state({ taken: 2, counting: 2, mine: new Map([[0, fakeJpeg()]]) }));
    const ch = new FakeDataChannel();
    b.ex.attach(ch);
    await flush();
    return { ...b, ch };
  }
  async function send(ch: FakeDataChannel, i: number, photo: Blob) {
    ch.receive(JSON.stringify({ t: "photo", i, whose: "sender", size: photo.size }));
    const bytes = await photo.arrayBuffer();
    for (let at = 0; at < bytes.byteLength; at += 16 * 1024)
      ch.receive(bytes.slice(at, at + 16 * 1024));
    await flush();
  }

  it("a second copy of their photo 1, once you have it: ignored, the first one stays", async () => {
    const { ch, got: received } = await me();
    await send(ch, 1, fakeJpeg(1000));
    await send(ch, 1, fakeJpeg(1500));
    expect(received.map((g) => g.size)).toEqual([1000]);
  });

  it("…also once the page has saved it (it's in this browser's state, not just received here)", async () => {
    const b = browser();
    exchanges.push(b.ex);
    b.ex.update(state({ taken: 2, counting: 2, theirs: new Map([[1, fakeJpeg(1000)]]) }));
    const ch = new FakeDataChannel();
    b.ex.attach(ch);
    await flush();
    await send(ch, 1, fakeJpeg(1500));
    expect(got(b)).toEqual([]);
  });

  it("a copy of one you don't have yet (the first didn't open) is still taken", async () => {
    const { ch, got: received } = await me();
    await send(ch, 1, fakeJpeg(1000, 0)); // doesn't open
    await send(ch, 1, fakeJpeg(1000));
    expect(received.map((g) => g.size)).toEqual([1000]);
  });
});

describe("#48 P8 (review): a partner can't make you download a photo over and over", () => {
  it("copies started but cut off: at most 4 per photo per round, then the channel is closed", async () => {
    const me = browser();
    exchanges.push(me.ex);
    me.ex.update(state({ taken: 2, counting: 2, mine: new Map([[0, fakeJpeg()]]) }));
    const piece = (await fakeJpeg(40_000).arrayBuffer()).slice(0, 16 * 1024);
    let last: FakeDataChannel | null = null;
    for (let n = 0; n < 5; n++) {
      const ch = new FakeDataChannel();
      me.ex.attach(ch);
      ch.receive(JSON.stringify({ t: "photo", i: 1, whose: "sender", size: 40_000 }));
      if (ch.readyState === "open") ch.receive(piece);
      await flush();
      last = ch;
    }
    expect(last!.readyState).toBe("closed"); // the 5th
  });
});
