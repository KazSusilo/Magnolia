import { afterEach, describe, expect, it, vi } from "vitest";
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

/** The pretend decoder: the JPEG's fill byte says its size (7: 960×1080, 9: 1920×1080, 8: 1921×1080, 0: broken). */
async function decode(photo: Blob) {
  const fill = new Uint8Array(await photo.arrayBuffer())[3];
  if (fill === 7) return { width: 960, height: 1080 };
  if (fill === 9) return { width: 1920, height: 1080 };
  if (fill === 8) return { width: 1921, height: 1080 };
  if (fill === 6) return { width: 1920, height: 1081 };
  return null;
}

type Got = Array<{ index: number; whose: "partner" | "you"; size: number }>;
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
    await sendPhoto(ch, -1, fakeJpeg());
    expect(got).toEqual([]);
    expect(ch.readyState).toBe("open");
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

  it("a third copy of the same photo: dropped (2 at most: one resend after a dropout)", async () => {
    const { ch, got } = await victim();
    for (let n = 0; n < 3; n++) await sendPhoto(ch, 0, fakeJpeg(1000 + n));
    expect(got.map((g) => g.size)).toEqual([1000, 1001]);
  });

  it("not a JPEG, or one that doesn't open: dropped", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 0, new Blob([new Uint8Array(1000).fill(7)], { type: "image/png" }));
    await sendPhoto(ch, 1, fakeJpeg(1000, 0));
    expect(got).toEqual([]);
  });

  it("1920×1080: accepted; 1921 wide or 1081 tall: dropped", async () => {
    const { ch, got } = await victim();
    await sendPhoto(ch, 0, fakeJpeg(1000, 8));
    await sendPhoto(ch, 0, fakeJpeg(1000, 6));
    expect(got).toEqual([]);
    await sendPhoto(ch, 1, fakeJpeg(1000, 9));
    expect(got.map((g) => g.index)).toEqual([1]);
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
