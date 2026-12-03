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
    });
    expect(parseServerMessage(raw)).toMatchObject({ type: "welcome", you: { role: "guest" } });
  });

  it("rejects an invalid role", () => {
    const raw = JSON.stringify({ type: "peer-left", role: "admin" });
    expect(parseServerMessage(raw)).toBeNull();
  });
});
