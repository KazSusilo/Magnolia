import { describe, expect, it } from "vitest";
import {
  BRUSH_PRESETS,
  BRUSH_SIZES,
  BoothStateSchema,
  ClientMessageSchema,
  DEFAULT_BOOTH,
  DOODLE_H,
  DOODLE_W,
  DoodleActionSchema,
  DoodleStateSchema,
  HexColourSchema,
  INK,
  LIMITS,
  POINT_SCALE,
  PATTERNS,
  SIZE_MAX,
  SIZE_MIN,
  SignalSchema,
  TONES,
  WHITE,
  WHITE_PAPER,
  decodePoints,
  encodeDoodleMessage,
  encodePoints,
  paperName,
  parseDoodleMessage,
  roundDoodlePoint,
  samePaper,
  type DoodleMessage,
  type Pt,
} from "./index";

/**
 * #80 Doodle part 1: the shared shapes (tests written from docs/specs/80-doodle.md before the code). Numbers are
 * the spec's own, literally: a 1600 × 1200 page, points rounded to 1/32 of a page pixel (0..51200 across, 0..38400
 * down), sizes 1 to 80, a stroke at most 5,000 points, a catch-up page at most 8 MiB.
 */

/** Little-endian uint16 pairs to base64, by hand (so the codec is checked against something it didn't make). */
function b64(units: number[]): string {
  let s = "";
  for (const u of units) s += String.fromCharCode(u & 0xff, (u >> 8) & 0xff);
  return btoa(s);
}

describe("#80 P3: the page and its points", () => {
  it("the page's own pixels are 1600 × 1200; points are whole 1/32 page pixels", () => {
    expect(DOODLE_W).toBe(1600);
    expect(DOODLE_H).toBe(1200);
    expect(POINT_SCALE).toBe(32);
  });

  it("rounds a point to 1/32 of a page pixel (51200 steps across, 38400 down)", () => {
    expect(roundDoodlePoint([0.123456789, 0.987654321])).toEqual([6321 / 51200, 37926 / 38400]);
    expect(roundDoodlePoint([0.5, 0.5])).toEqual([0.5, 0.5]);
    // Half a step rounds up; a quarter step rounds down.
    expect(roundDoodlePoint([0.5 / 51200, 0.25 / 38400])).toEqual([1 / 51200, 0]);
  });

  it("boundary: 0 and 1 are kept exactly; anything outside is held to the page's edge", () => {
    expect(roundDoodlePoint([0, 0])).toEqual([0, 0]);
    expect(roundDoodlePoint([1, 1])).toEqual([1, 1]);
    expect(roundDoodlePoint([-0.2, 1.7])).toEqual([0, 1]);
    expect(roundDoodlePoint([Number.NaN, Number.POSITIVE_INFINITY])).toEqual([0, 0]);
  });

  it("encodes as little-endian uint16 pairs in base64", () => {
    // 0,0 then 51200 (0xC800), 38400 (0x9600).
    expect(
      encodePoints([
        [0, 0],
        [1, 1],
      ]),
    ).toBe("AAAAAADIAJY=");
    expect(encodePoints([[0.5, 0.25]])).toBe(b64([25600, 9600]));
  });

  it("round trip: what you draw is exactly the rounded points your partner gets", () => {
    const pts: Pt[] = [];
    for (let i = 0; i < 300; i++) pts.push([Math.random(), Math.random()]);
    const back = decodePoints(encodePoints(pts));
    expect(back).toEqual(pts.map(roundDoodlePoint));
    // Rounding twice changes nothing.
    expect(decodePoints(encodePoints(back!))).toEqual(back);
  });

  it("boundary: 5,000 points is fine, 5,001 is refused", () => {
    const five = Array.from({ length: 5000 }, (_, i) => [i % 2, 0.5] as Pt);
    expect(decodePoints(encodePoints(five))).toHaveLength(5000);
    const units = Array.from({ length: 5001 * 2 }, () => 7);
    expect(decodePoints(b64(units))).toBeNull();
  });

  it("attack: a point outside the page (over 51200 across or 38400 down) is refused", () => {
    expect(decodePoints(b64([51200, 38400]))).toEqual([[1, 1]]);
    expect(decodePoints(b64([51201, 0]))).toBeNull();
    expect(decodePoints(b64([0, 38401]))).toBeNull();
    expect(decodePoints(b64([65535, 65535]))).toBeNull();
    expect(decodePoints(b64([10, 10, 51201, 10]))).toBeNull();
  });

  it.each([
    ["empty", ""],
    ["not base64", "!!!!"],
    ["base64 with a space", "AAAA AAAA"],
    ["a length that isn't a multiple of 4", "AAAAA"],
    ["2 bytes (half a point)", "AAA="],
    ["3 bytes (an odd length)", "AAAA"],
    ["6 bytes (a point and a half)", "AAAAAAAA"],
    ["misplaced padding", "A=AA"],
  ])("attack: malformed points are refused: %s", (_label, s) => {
    expect(decodePoints(s)).toBeNull();
  });
});

describe("#80 P4: brush, colours and paper (carried from the mockup)", () => {
  it("the 8 colour boxes, in order", () => {
    expect(BRUSH_PRESETS).toEqual([
      ["#2a2340", "Ink"],
      ["#ffffff", "White"],
      ["#ef4444", "Red"],
      ["#f97316", "Orange"],
      ["#ffd43b", "Yellow"],
      ["#16a34a", "Green"],
      ["#2f62d6", "Blue"],
      ["#e8579c", "Pink"],
    ]);
    expect(INK).toBe("#2a2340");
    expect(WHITE).toBe("#ffffff");
  });

  it("Thin 6, Medium 18, Thick 48; the slider 1 to 80", () => {
    expect(BRUSH_SIZES).toEqual([
      [6, "Thin"],
      [18, "Medium"],
      [48, "Thick"],
    ]);
    expect(SIZE_MIN).toBe(1);
    expect(SIZE_MAX).toBe(80);
  });

  it("paper: White (#ffffff) or Night (#211c38) × Blank, Grid, Lined; the names as P21 says", () => {
    expect(TONES.white.colour).toBe("#ffffff");
    expect(TONES.night.colour).toBe("#211c38");
    expect(PATTERNS).toEqual({ blank: "Blank", grid: "Grid", lined: "Lined" });
    expect(WHITE_PAPER).toEqual({ tone: "white", pattern: "blank" });
    const names = (["white", "night"] as const).flatMap((tone) =>
      (["blank", "grid", "lined"] as const).map((pattern) => paperName({ tone, pattern })),
    );
    expect(names).toEqual([
      "White",
      "White, grid",
      "White, lined",
      "Night",
      "Night, grid",
      "Night, lined",
    ]);
    expect(samePaper({ tone: "white", pattern: "grid" }, { tone: "white", pattern: "grid" })).toBe(
      true,
    );
    expect(samePaper({ tone: "white", pattern: "grid" }, { tone: "night", pattern: "grid" })).toBe(
      false,
    );
  });

  it.each(["#2f62d6", "#FFFFFF", "#000000", "#aBc123"])(
    "a colour is # and 6 hex digits: %s",
    (c) => {
      expect(HexColourSchema.safeParse(c).success).toBe(true);
    },
  );
  it.each(["2f62d6", "#2f62d", "#2f62d6f", "#ggg000", "#fff", "red", "", " #2f62d6", "#2f62d6\n"])(
    "negative: not a colour: %j",
    (c) => {
      expect(HexColourSchema.safeParse(c).success).toBe(false);
    },
  );
});

// --- The channel's messages (P7, P12) ---

const PTS = encodePoints([
  [0.1, 0.2],
  [0.3, 0.4],
]);
const stroke = { k: "stroke", tool: "brush", colour: "#2f62d6", size: 18, pts: PTS };
const VALID: Record<string, unknown> = {
  hello: { t: "hello", p: 7, have: 0, caught: false },
  live: { t: "live", p: 7, id: 1, tool: "eraser", colour: "#ffffff", size: 80, pts: PTS, from: 0 },
  drop: { t: "drop", p: 7, id: 2 },
  "act (guest, no seq)": { t: "act", p: 7, id: 3, by: "guest", a: stroke },
  "act (host, seq)": { t: "act", p: 7, id: 3, by: "host", seq: 1, a: stroke },
  "act undo": { t: "act", p: 7, id: 4, by: "host", seq: 2, a: { k: "undo", targets: [1] } },
  "act clear": { t: "act", p: 7, id: 5, by: "host", seq: 3, a: { k: "clear" } },
  "act paper": {
    t: "act",
    p: 7,
    id: 6,
    by: "host",
    seq: 4,
    a: { k: "paper", paper: { tone: "night", pattern: "lined" } },
  },
  num: { t: "num", p: 7, id: 3, seq: 1 },
  page: {
    t: "page",
    p: 7,
    seq: 40,
    size: 8 * 1024 * 1024,
    paper: { tone: "white", pattern: "grid" },
  },
  pt: { t: "pt", p: 7, x: 51200, y: 38400, colour: "#e8579c", tool: "brush" },
  "pt away": { t: "pt", p: 7, away: true },
};

const withAct = (a: unknown) => JSON.stringify({ t: "act", p: 7, id: 3, by: "guest", a });

describe("#80 P7, P12: the channel's messages", () => {
  it.each(Object.entries(VALID))("parses %s", (_label, m) => {
    const parsed = parseDoodleMessage(JSON.stringify(m));
    expect(parsed).toEqual(m);
    // And the encoder gives back something that parses to the same.
    expect(parseDoodleMessage(encodeDoodleMessage(parsed!))).toEqual(m);
  });

  it("a stroke of 5,000 points fits in one act", () => {
    const pts = encodePoints(
      Array.from({ length: 5000 }, (_, i) => [i / 5000, 1 - i / 5000] as Pt),
    );
    const m = { t: "act", p: 1, id: 2147483647, by: "guest", a: { ...stroke, pts } };
    expect(parseDoodleMessage(JSON.stringify(m))).toEqual(m);
  });

  it.each([
    ["not JSON", "{oops"],
    ["JSON but not an object", "42"],
    ["null", "null"],
    ["an array", "[]"],
    ["an unknown kind", JSON.stringify({ t: "erase-everything", p: 7 })],
    ["a missing kind", JSON.stringify({ p: 7, id: 1 })],
    ["missing p", JSON.stringify({ t: "drop", id: 2 })],
    ["p 0", JSON.stringify({ t: "drop", p: 0, id: 2 })],
    ["p over 2^31 - 1", JSON.stringify({ t: "drop", p: 2147483648, id: 2 })],
    ["p as a string", JSON.stringify({ t: "drop", p: "7", id: 2 })],
    ["p not whole", JSON.stringify({ t: "drop", p: 7.5, id: 2 })],
    ["id 0", JSON.stringify({ t: "drop", p: 7, id: 0 })],
    ["id over 2^31 - 1", JSON.stringify({ t: "drop", p: 7, id: 2147483648 })],
    ["id as a string", JSON.stringify({ t: "drop", p: 7, id: "2" })],
    ["hello with a negative have", JSON.stringify({ t: "hello", p: 7, have: -1, caught: true })],
    ["hello with caught as a string", JSON.stringify({ t: "hello", p: 7, have: 0, caught: "yes" })],
    ["num with seq 0", JSON.stringify({ t: "num", p: 7, id: 3, seq: 0 })],
    ["act with seq 0", JSON.stringify({ t: "act", p: 7, id: 3, by: "host", seq: 0, a: stroke })],
    ["act by someone else", JSON.stringify({ t: "act", p: 7, id: 3, by: "stranger", a: stroke })],
    ["act with no action", JSON.stringify({ t: "act", p: 7, id: 3, by: "guest" })],
    ["an unknown action", withAct({ k: "explode" })],
    ["a stroke with size 0", withAct({ ...stroke, size: 0 })],
    ["a stroke with size 81", withAct({ ...stroke, size: 81 })],
    ["a stroke with size 1.5", withAct({ ...stroke, size: 1.5 })],
    ["a stroke with a colour that isn't #RRGGBB", withAct({ ...stroke, colour: "red" })],
    ["a stroke with a 3-digit colour", withAct({ ...stroke, colour: "#fff" })],
    ["a stroke with an unknown tool", withAct({ ...stroke, tool: "bucket" })],
    ["a stroke with no points", withAct({ ...stroke, pts: "" })],
    ["a stroke with malformed points", withAct({ ...stroke, pts: "!!!!" })],
    ["a stroke with a point outside the page", withAct({ ...stroke, pts: b64([51201, 0]) })],
    ["a stroke with points as an array", withAct({ ...stroke, pts: [[0, 0]] })],
    ["an undo with no targets", withAct({ k: "undo", targets: [] })],
    ["an undo with 9 targets", withAct({ k: "undo", targets: [1, 2, 3, 4, 5, 6, 7, 8, 9] })],
    ["an undo of seq 0", withAct({ k: "undo", targets: [0] })],
    ["paper of an unknown tone", withAct({ k: "paper", paper: { tone: "red", pattern: "blank" } })],
    [
      "paper of an unknown pattern",
      withAct({ k: "paper", paper: { tone: "white", pattern: "dots" } }),
    ],
    ["live with size 0", JSON.stringify({ ...(VALID.live as object), size: 0 })],
    ["live with size 81", JSON.stringify({ ...(VALID.live as object), size: 81 })],
    [
      "live with a colour that isn't #RRGGBB",
      JSON.stringify({ ...(VALID.live as object), colour: "#12345" }),
    ],
    ["live with a negative from", JSON.stringify({ ...(VALID.live as object), from: -1 })],
    [
      "live from 5,000 (past the last point a stroke has)",
      JSON.stringify({ ...(VALID.live as object), from: 5000 }),
    ],
    ["page with size 0", JSON.stringify({ ...(VALID.page as object), size: 0 })],
    ["page over 8 MiB", JSON.stringify({ ...(VALID.page as object), size: 8 * 1024 * 1024 + 1 })],
    ["page with no paper", JSON.stringify({ t: "page", p: 7, seq: 4, size: 10 })],
    ["pt over 51200 across", JSON.stringify({ ...(VALID.pt as object), x: 51201 })],
    ["pt over 38400 down", JSON.stringify({ ...(VALID.pt as object), y: 38401 })],
    ["pt below 0", JSON.stringify({ ...(VALID.pt as object), x: -1 })],
    ["pt not whole", JSON.stringify({ ...(VALID.pt as object), x: 0.5 })],
    ["pt with a bad colour", JSON.stringify({ ...(VALID.pt as object), colour: "pink" })],
    ["pt away: false", JSON.stringify({ t: "pt", p: 7, away: false })],
  ])("attack: refuses %s", (_label, raw) => {
    expect(parseDoodleMessage(raw)).toBeNull();
  });

  it("attack: NaN and Infinity are refused wherever a number goes", () => {
    // JSON has no NaN or Infinity, so they can only arrive as text that isn't JSON, or as huge numbers.
    expect(parseDoodleMessage('{"t":"drop","p":NaN,"id":1}')).toBeNull();
    expect(parseDoodleMessage('{"t":"drop","p":Infinity,"id":1}')).toBeNull();
    expect(parseDoodleMessage('{"t":"drop","p":1e400,"id":1}')).toBeNull();
    expect(
      parseDoodleMessage('{"t":"pt","p":1,"x":1e400,"y":0,"colour":"#000000","tool":"brush"}'),
    ).toBeNull();
    expect(
      parseDoodleMessage(withAct({ ...stroke, size: 18 }).replace('"size":18', '"size":1e400')),
    ).toBeNull();
  });

  it("boundary: a message of 32 KiB of text is read; one character more is refused", () => {
    const base = JSON.stringify({ t: "drop", p: 7, id: 2 });
    const at = base.slice(0, -1) + " ".repeat(32 * 1024 - base.length) + "}";
    expect(at.length).toBe(32 * 1024);
    expect(parseDoodleMessage(at)).toEqual({ t: "drop", p: 7, id: 2 });
    const over = base.slice(0, -1) + " ".repeat(32 * 1024 - base.length + 1) + "}";
    expect(parseDoodleMessage(over)).toBeNull();
  });

  it("fuzz: random JSON shapes never throw, and anything accepted is a known kind", () => {
    let seed = 80;
    const rnd = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const atoms = [
      0,
      1,
      -1,
      7,
      1.5,
      51200,
      51201,
      2147483648,
      "",
      "x",
      "#2f62d6",
      PTS,
      true,
      false,
      null,
    ];
    const keys = [
      "t",
      "p",
      "id",
      "by",
      "seq",
      "a",
      "k",
      "have",
      "caught",
      "size",
      "pts",
      "x",
      "y",
      "away",
    ];
    const kinds = ["hello", "live", "drop", "act", "num", "page", "pt", "stroke", "undo", "clear"];
    const value = (depth: number): unknown => {
      const r = rnd();
      if (depth > 3 || r < 0.5) return atoms[Math.floor(rnd() * atoms.length)];
      if (r < 0.6) return kinds[Math.floor(rnd() * kinds.length)];
      if (r < 0.75) return Array.from({ length: Math.floor(rnd() * 4) }, () => value(depth + 1));
      const o: Record<string, unknown> = {};
      for (let i = Math.floor(rnd() * 6); i > 0; i--)
        o[keys[Math.floor(rnd() * keys.length)]!] = value(depth + 1);
      if (rnd() < 0.7) o.t = kinds[Math.floor(rnd() * kinds.length)];
      if (rnd() < 0.7) o.p = 7;
      return o;
    };
    let accepted = 0;
    for (let i = 0; i < 5000; i++) {
      const text = JSON.stringify(value(0)) ?? "";
      let parsed: DoodleMessage | null = null;
      expect(() => (parsed = parseDoodleMessage(text))).not.toThrow();
      if (parsed) {
        accepted++;
        expect(["hello", "live", "drop", "act", "num", "page", "pt"]).toContain(
          (parsed as DoodleMessage).t,
        );
      }
    }
    // Also raw strings that aren't JSON at all.
    for (let i = 0; i < 500; i++) {
      const text = Array.from({ length: Math.floor(rnd() * 40) }, () =>
        String.fromCharCode(Math.floor(rnd() * 128)),
      ).join("");
      expect(() => parseDoodleMessage(text)).not.toThrow();
    }
    expect(accepted).toBeLessThan(5000);
  });

  it("the action schema on its own: a stroke, an undo of 1 to 8, a clear, a paper", () => {
    expect(DoodleActionSchema.safeParse(stroke).success).toBe(true);
    expect(DoodleActionSchema.safeParse({ ...stroke, size: 1 }).success).toBe(true);
    expect(DoodleActionSchema.safeParse({ ...stroke, size: 80 }).success).toBe(true);
    expect(
      DoodleActionSchema.safeParse({ k: "undo", targets: [1, 2, 3, 4, 5, 6, 7, 8] }).success,
    ).toBe(true);
    expect(DoodleActionSchema.safeParse({ k: "clear" }).success).toBe(true);
    expect(DoodleActionSchema.safeParse({ k: "paper", paper: WHITE_PAPER }).success).toBe(true);
  });
});

describe("#80 P11: the direct connection's setup messages, through the room", () => {
  const session = "abcdEFGH1234";
  it.each([
    { kind: "doodle-hello", session },
    { kind: "doodle-description", session, description: { type: "offer", sdp: "v=0" } },
    { kind: "doodle-description", session, description: { type: "answer", sdp: "v=0" } },
    {
      kind: "doodle-candidate",
      session,
      candidate: { candidate: "candidate:1 1 udp 1 1.2.3.4 5 typ host" },
    },
    { kind: "doodle-candidate", session, candidate: null },
  ])("parses %j", (signal) => {
    expect(SignalSchema.parse(signal)).toEqual(signal);
    expect(ClientMessageSchema.safeParse({ type: "signal", signal }).success).toBe(true);
  });

  it.each([
    ["a bad session", { kind: "doodle-hello", session: "no!" }],
    ["no session", { kind: "doodle-hello" }],
    [
      "a description over 12 KB (as the call's)",
      {
        kind: "doodle-description",
        session,
        description: { type: "offer", sdp: "v".repeat(12 * 1024 + 1) },
      },
    ],
    [
      "a candidate over 1,024 characters (as the call's)",
      { kind: "doodle-candidate", session, candidate: { candidate: "c".repeat(1025) } },
    ],
    [
      "a description of an unknown type",
      { kind: "doodle-description", session, description: { type: "x", sdp: "v" } },
    ],
  ])("attack: refuses %s", (_label, signal) => {
    expect(SignalSchema.safeParse(signal).success).toBe(false);
  });

  it("P12: nothing drawn can go to the room: a drawing message isn't a room message", () => {
    for (const m of Object.values(VALID)) {
      expect(ClientMessageSchema.safeParse(m).success).toBe(false);
      expect(ClientMessageSchema.safeParse({ type: "signal", signal: m }).success).toBe(false);
    }
  });
});

describe("#80 P1: the booth knows Doodle's page number and screen", () => {
  it("a booth on step draw with a doodle parses", () => {
    const booth = { ...DEFAULT_BOOTH, step: "draw", doodle: { page: 123456, screen: "draw" } };
    expect(BoothStateSchema.parse(booth)).toEqual(booth);
  });

  it("the default booth has no doodle", () => {
    expect(DEFAULT_BOOTH.doodle).toBeNull();
  });

  it("an older saved booth without the field still parses (no doodle)", () => {
    const old: Record<string, unknown> = { ...DEFAULT_BOOTH };
    delete old.doodle;
    expect(BoothStateSchema.parse(old).doodle).toBeNull();
  });

  it("boundary: page 1 and 2^31 - 1; attack: 0, 2^31, a fraction, another screen", () => {
    expect(DoodleStateSchema.safeParse({ page: 1, screen: "draw" }).success).toBe(true);
    expect(DoodleStateSchema.safeParse({ page: 2147483647, screen: "draw" }).success).toBe(true);
    expect(DoodleStateSchema.safeParse({ page: 0, screen: "draw" }).success).toBe(false);
    expect(DoodleStateSchema.safeParse({ page: 2147483648, screen: "draw" }).success).toBe(false);
    expect(DoodleStateSchema.safeParse({ page: 1.5, screen: "draw" }).success).toBe(false);
    // (#83: the last look is its second screen, P24; anything else is still refused.)
    expect(DoodleStateSchema.safeParse({ page: 1, screen: "done" }).success).toBe(true);
    expect(DoodleStateSchema.safeParse({ page: 1, screen: "end" }).success).toBe(false);
  });
});

describe("#80 P12: the channel's limits are the spec's numbers", () => {
  it("live, actions, catch-ups, requests and the cut-off", () => {
    expect(LIMITS.doodleLiveMessagesPerSecond).toBe(20);
    expect(LIMITS.doodleLivePointsPerSecond).toBe(120);
    expect(LIMITS.doodleMaxStrokePoints).toBe(5000);
    expect(LIMITS.doodleActionsPerSecond).toBe(20);
    expect(LIMITS.doodleUndoDepth).toBe(100);
    expect(LIMITS.doodleKeptActions).toBe(200);
    expect(LIMITS.doodleKeptBytes).toBe(16 * 1024 * 1024);
    expect(LIMITS.doodleWaitingActions).toBe(300);
    expect(LIMITS.doodleCatchUpBytes).toBe(8 * 1024 * 1024);
    expect(LIMITS.doodleCatchUpsPerHour).toBe(4);
    expect(LIMITS.doodleRequestsPerSecond).toBe(1);
    expect(LIMITS.doodleCutOffFactor).toBe(2);
  });
});
