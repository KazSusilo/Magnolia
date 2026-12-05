import { describe, expect, it } from "vitest";
import { parseClientMessage, parseServerMessage } from "./messages";

describe("room-moved", () => {
  it("only accepts a real room code (defence in depth: the website navigates to it)", () => {
    const seatKey = "k".repeat(43);
    expect(
      parseServerMessage(JSON.stringify({ type: "room-moved", code: "ABCDEF", seatKey })),
    ).not.toBeNull();
    for (const code of ["../evil", "https://x.example", "abc", ""]) {
      expect(parseServerMessage(JSON.stringify({ type: "room-moved", code, seatKey }))).toBeNull();
    }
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
      },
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
