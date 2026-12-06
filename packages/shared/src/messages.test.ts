import { describe, expect, it } from "vitest";
import { API_ERRORS } from "./api";
import { CLOSE_CODES, parseClientMessage, parseServerMessage } from "./messages";

describe("P6, P7: the protocol has no Refresh room", () => {
  it("a refresh-room request isn't a message any more", () => {
    expect(parseClientMessage(JSON.stringify({ type: "refresh-room" }))).toBeNull();
  });

  it("nor is the room-moved reply, and there are no 'removed'/'moved' close codes", () => {
    const seatKey = "k".repeat(43);
    expect(
      parseServerMessage(JSON.stringify({ type: "room-moved", code: "ABCDEF", seatKey })),
    ).toBeNull();
    expect(Object.values(CLOSE_CODES)).not.toContain(4013);
    expect(Object.values(CLOSE_CODES)).not.toContain(4014);
    expect(Object.keys(CLOSE_CODES)).not.toContain("removed");
    expect(Object.keys(CLOSE_CODES)).not.toContain("moved");
  });

  it("an old code is only 'ended' or 'not found': there's no 'refreshed' answer", () => {
    expect(API_ERRORS).toContain("room-ended");
    expect(API_ERRORS).toContain("room-not-found");
    expect(API_ERRORS).not.toContain("room-refreshed");
  });
});

describe("parseClientMessage", () => {
  it.each([
    ['{"type":"leave"}', { type: "leave" }],
    ['{"type":"hello","name":"Alex"}', { type: "hello", name: "Alex" }],
    ['{"type":"set-name","name":""}', { type: "set-name", name: "" }],
  ])("accepts %s", (raw, parsed) => {
    expect(parseClientMessage(raw)).toEqual(parsed);
  });

  it.each([
    ["not JSON", "{oops"],
    ["unknown type", '{"type":"hack"}'],
    ["missing name", '{"type":"hello"}'],
    ["name of the wrong type", '{"type":"hello","name":42}'],
    ["absurdly long name", JSON.stringify({ type: "hello", name: "x".repeat(201) })],
    ["non-string payload", new ArrayBuffer(4)],
  ])("rejects %s", (_label, raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });
});

describe("#11 P13: names in a hello are bounded at 200 characters", () => {
  it("#11 P13: a 200-character name is accepted in a hello (and set-name); 201 is refused", () => {
    const name200 = "x".repeat(200);
    const name201 = "x".repeat(201);
    expect(parseClientMessage(JSON.stringify({ type: "hello", name: name200 }))).toEqual({
      type: "hello",
      name: name200,
    });
    expect(parseClientMessage(JSON.stringify({ type: "hello", name: name201 }))).toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "set-name", name: name200 }))).not.toBeNull();
    expect(parseClientMessage(JSON.stringify({ type: "set-name", name: name201 }))).toBeNull();
  });
});

describe("parseServerMessage", () => {
  it("accepts a welcome message", () => {
    const raw = JSON.stringify({
      type: "welcome",
      you: { role: "guest", name: "Sam" },
      peers: [{ role: "host", name: "Alex" }],
      maxParticipants: 2,
      booth: {
        layout: "4-cut",
        left: "host",
        step: "layout",
        ready: { host: false, guest: false },
        shoot: {
          timer: 3,
          oneByOne: true,
          screen: "get-ready",
          photos: [],
          run: null,
          stopped: null,
        },
      },
      at: 1_000,
    });
    expect(parseServerMessage(raw)).toMatchObject({ type: "welcome", you: { role: "guest" } });
  });

  it("rejects an invalid role", () => {
    const raw = JSON.stringify({ type: "peer-left", role: "admin" });
    expect(parseServerMessage(raw)).toBeNull();
  });
});

describe("video setup messages (signal)", () => {
  const session = "abcDEF123456ghij";
  const ok = [
    { kind: "description", session, description: { type: "offer", sdp: "v=0" } },
    { kind: "description", session, description: { type: "answer", sdp: "v=0" } },
    {
      kind: "candidate",
      session,
      candidate: { candidate: "candidate:1", sdpMid: "0", sdpMLineIndex: 0 },
    },
    { kind: "candidate", session, candidate: null },
    { kind: "media", session, camera: true, mic: false },
    { kind: "media", session, camera: true, mic: false, hasMic: false }, // no mic at all
  ];
  it.each(ok)("accepts %j", (signal) => {
    expect(parseClientMessage(JSON.stringify({ type: "signal", signal }))).not.toBeNull();
  });

  const bad = [
    { kind: "description", description: { type: "offer", sdp: "v=0" } }, // no session
    { kind: "description", session: "short", description: { type: "offer", sdp: "v=0" } },
    { kind: "description", session, description: { type: "pranswer", sdp: "v=0" } },
    {
      kind: "description",
      session,
      description: { type: "offer", sdp: "x".repeat(12 * 1024 + 1) },
    },
    { kind: "candidate", session, candidate: { candidate: "c".repeat(1025) } },
    { kind: "candidate", session, candidate: { candidate: "c", sdpMLineIndex: -1 } },
    { kind: "media", session, camera: 1, mic: false },
    { kind: "media", session, camera: true, mic: false, hasMic: "no" },
    { kind: "unknown", session },
  ];
  it.each(bad)("refuses %j", (signal) => {
    expect(parseClientMessage(JSON.stringify({ type: "signal", signal }))).toBeNull();
  });

  it("the server's copy says who it's from", () => {
    const signal = { kind: "media", session, camera: true, mic: true };
    expect(
      parseServerMessage(JSON.stringify({ type: "signal", from: "host", signal })),
    ).toMatchObject({ from: "host" });
    expect(parseServerMessage(JSON.stringify({ type: "signal", from: "boss", signal }))).toBeNull();
  });
});

describe("#18 the Pick messages", () => {
  it("a move: a slot 0–3, a photo 0–5 or none, and what you saw there", () => {
    for (const m of [
      { type: "set-pick", slot: 0, photo: 5, was: null },
      { type: "set-pick", slot: 3, photo: null, was: 2 },
    ]) {
      expect(parseClientMessage(JSON.stringify(m))).toEqual(m);
    }
  });

  it.each([
    { type: "set-pick", slot: 4, photo: 0, was: null },
    { type: "set-pick", slot: -1, photo: 0, was: null },
    { type: "set-pick", slot: 0.5, photo: 0, was: null },
    { type: "set-pick", slot: 0, photo: 6, was: null },
    { type: "set-pick", slot: 0, photo: "1", was: null },
    { type: "set-pick", slot: 0, photo: 1 }, // (what you saw is required)
    { type: "set-pick", slot: 0, photo: 1, was: 6 },
  ])("refuses %j", (m) => {
    expect(parseClientMessage(JSON.stringify(m))).toBeNull();
  });

  it("Next on Pick names the card you saw (up to 4 slots)", () => {
    const m = { type: "set-ready", ready: true, layout: "2-cut", pick: [3, null] };
    expect(parseClientMessage(JSON.stringify(m))).toEqual(m);
    expect(parseClientMessage(JSON.stringify({ ...m, pick: [0, 1, 2, 3, 4] }))).toBeNull();
  });
});
