import { describe, expect, it } from "vitest";
import { parseClientMessage, parseServerMessage } from "./messages";

describe("parseClientMessage", () => {
  it("accepts a valid message", () => {
    expect(parseClientMessage('{"type":"leave"}')).toEqual({ type: "leave" });
  });

  it.each([
    ["not JSON", "{oops"],
    ["unknown type", '{"type":"hack"}'],
    ["non-string payload", new ArrayBuffer(4)],
  ])("rejects %s", (_label, raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });
});

describe("parseServerMessage", () => {
  it("accepts a welcome message", () => {
    const raw = JSON.stringify({
      type: "welcome",
      role: "host",
      participantCount: 1,
      maxParticipants: 2,
    });
    expect(parseServerMessage(raw)).toMatchObject({ type: "welcome", role: "host" });
  });

  it("rejects an invalid role", () => {
    const raw = JSON.stringify({
      type: "welcome",
      role: "admin",
      participantCount: 1,
      maxParticipants: 2,
    });
    expect(parseServerMessage(raw)).toBeNull();
  });
});
