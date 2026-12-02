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
    expect(LIMITS.wrongCodesPerIpBeforeChallenge).toBeGreaterThan(LIMITS.wrongCodesPerDevice);
    expect(LIMITS.wrongCodesPerIpHardLimit).toBeGreaterThan(LIMITS.wrongCodesPerIpBeforeChallenge);
  });

  it("the attempts-left countdown starts after the first wrong code", () => {
    expect(LIMITS.showAttemptsLeftAt).toBe(LIMITS.wrongCodesPerDevice - 2);
  });

  it("rooms default to 2 people and can never exceed 4", () => {
    expect(LIMITS.defaultMaxParticipants).toBe(2);
    expect(LIMITS.absoluteMaxParticipants).toBe(4);
  });
});
