import { describe, expect, it } from "vitest";
import { ApiErrorSchema, CheckRoomRequestSchema, CreateRoomRequestSchema } from "./api";
import { LIMITS } from "./limits";

describe("API request formats", () => {
  it("accepts a well-formed create request and rejects missing fields", () => {
    expect(CreateRoomRequestSchema.safeParse({ deviceId: "d", turnstileToken: "t" }).success).toBe(
      true,
    );
    expect(CreateRoomRequestSchema.safeParse({ deviceId: "d" }).success).toBe(false);
    expect(CheckRoomRequestSchema.safeParse({}).success).toBe(false);
  });

  it("rejects absurdly long bot-check tokens", () => {
    const res = CreateRoomRequestSchema.safeParse({
      deviceId: "d",
      turnstileToken: "t".repeat(5000),
    });
    expect(res.success).toBe(false);
  });

  it("#11 P2: a 4,096-character bot-check token is accepted, 4,097 is refused (create and check)", () => {
    const deviceId = "d".repeat(32);
    const create = (n: number) =>
      CreateRoomRequestSchema.safeParse({ deviceId, turnstileToken: "t".repeat(n) }).success;
    const checkReq = (n: number) =>
      CheckRoomRequestSchema.safeParse({ deviceId, turnstileToken: "t".repeat(n) }).success;
    expect(create(4096)).toBe(true);
    expect(create(4097)).toBe(false);
    expect(checkReq(4096)).toBe(true);
    expect(checkReq(4097)).toBe(false);
  });

  it("error responses only use known error codes", () => {
    expect(
      ApiErrorSchema.safeParse({ error: "room-not-found", message: "m", attemptsLeft: 2 }).success,
    ).toBe(true);
    expect(ApiErrorSchema.safeParse({ error: "stack-trace", message: "m" }).success).toBe(false);
  });
});

describe("limits are internally consistent", () => {
  it("the IP backstops are more generous than the per-device limits", () => {
    expect(LIMITS.roomsCreatedPerIpPerDay).toBeGreaterThan(LIMITS.roomsCreatedPerDevicePerDay);
    expect(LIMITS.codeChecksPerIpBeforeChallenge).toBeGreaterThan(LIMITS.wrongCodesPerDevice);
    expect(LIMITS.codeChecksPerIpHardLimit).toBeGreaterThan(LIMITS.codeChecksPerIpBeforeChallenge);
  });

  it("the attempts-left countdown starts after the first wrong code", () => {
    expect(LIMITS.showAttemptsLeftAt).toBe(LIMITS.wrongCodesPerDevice - 2);
  });

  it("rooms default to 2 people and can never exceed 4", () => {
    expect(LIMITS.defaultMaxParticipants).toBe(2);
    expect(LIMITS.absoluteMaxParticipants).toBe(4);
  });
});
