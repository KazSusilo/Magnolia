import { describe, expect, it } from "vitest";
import { LIMITS } from "./limits";

/**
 * Every documented limit, as a literal number (from SECURITY.md, docs/DESIGN.md §8 and the #11-#13 specs).
 * Changing a limit must be a deliberate, visible change here too; adding or removing one fails this test.
 */
describe("limits", () => {
  it("the limits are the documented numbers", () => {
    expect({ ...LIMITS }).toStrictEqual({
      // Creating rooms
      roomsCreatedPerDevicePerDay: 30,
      roomsCreatedPerIpPerDay: 2000,
      // Wrong room codes
      wrongCodesPerDevice: 5,
      wrongCodeWindowMs: 900_000, // 15 min
      wrongCodeBlockMs: 900_000, // 15 min
      showAttemptsLeftAt: 3,
      codeChecksPerIpBeforeChallenge: 50,
      codeChecksPerIpHardLimit: 200,
      codeCheckIpWindowMs: 600_000, // 10 min
      rejoinsPerDevicePerRoom: 20, // a minute (#48 P4; was per 10 min)
      joinPassMs: 120_000, // 2 min
      staleSeatMs: 90_000, // 90 s
      // Rooms
      defaultMaxParticipants: 2,
      absoluteMaxParticipants: 4,
      emptyRoomTtlMs: 300_000, // 5 min
      maxSessionMs: 28_800_000, // 8 h
      seatKeyIdleMs: 1_800_000, // 30 min
      rejoinCardMs: 300_000, // 5 min
      partnerDropWaitMs: 30_000, // #42 P13
      helloTimeoutMs: 10_000, // 10 s
      retiredCodeTtlMs: 86_400_000, // 24 h
      nameChangeIntervalMs: 1000,
      colourChangeGapMs: 250, // #20 P21: at most one colour change per 250 ms each
      pickChangeGapMs: 250, // #30 P15: at most one pick change per 250 ms each
      timeChangeGapMs: 250, // #30 P11: at most one local-time change per 250 ms each
      rollGapMs: 3000, // #30 P17: one Random roll per room every 3 s
      codeChecksPerNetworkPerMinute: 30, // #40 P2
      codeChecksPerNetworkPerDay: 500, // #40, after the review (the user)
      // Bot checks (#40 P2: failed ones only, per network and per device; then 10 min blocked)
      failedBotChecksPerNetworkPerMinute: 10, // #48 P1 (was 100 per 10 min, and 5 per device)
      failedBotChecksPerBuildingPerMinute: 200,
      failedBotCheckBlockMs: 600_000, // 10 min
      // IPv6 (#40 P4): floor /56 and building /48
      ipv6FloorScale: 4,
      ipv6BuildingScale: 20,
      // Connections and messages
      connectionsPerIpPerMinute: 30,
      roomVisitorChecksPerHour: 30, // #48 P6
      connectionsPerNetworkPerDay: 2000, // #40 P3
      messagesPerSecond: 20,
      messageBurst: 50,
      maxMessageBytes: 16_384,
      seatMessagesPerHour: 1000,
      seatingsPerSeatPerHour: 60, // #40 P3
      roomAwakeMsPerHour: 1_200_000, // #40 P1: 20 min
      roomAwakeMsPerDay: 3_600_000, // #40 P1: 60 min
      boothChangeGapMs: 500,
      awakeGapMs: 10_000, // #40 P1: a message keeps a room awake at most 10 s
      // The brake (#40 P5)
      brakeAt: 0.9,
      floodPerAddressPerMinute: 60, // #44 P5 (#48 P3: was 300)
      floodPerBuildingPerMinute: 300,
      brakeReadEveryMs: 300_000, // 5 min
      freeRequestsPerDay: 100_000,
      freeGbSecondsPerDay: 13_000,
      freeRowsWrittenPerDay: 100_000,
      // The shoot (#17)
      photoGraceMs: 1000, // a photo counts only if a stop came at least 1 s after it
      cameraOffThenLeftMs: 2000, // #80: camera off, then gone within 2 s: told as leaving
      swapLockMs: 1000, // no Swap sides in the last 1 s before a photo
      // Photos sent to your partner (#18)
      maxPhotoBytes: 2_097_152, // 2 MB
      maxPhotoCopies: 2,
      maxPhotoWidth: 1920,
      maxPhotoHeight: 1080,
      photoChunkBytes: 16_384, // 16 KB
      photoBufferBytes: 1_048_576, // 1 MB
      // Video
      maxSdpBytes: 12_288,
      maxCandidateLength: 1024,
      // Call quality (#38 P1–P3, P8: one set of numbers; changed by #38 from 1.5 Mbit/s)
      callBitrate720Bps: 2_500_000,
      callBitrate1080Bps: 4_000_000,
      stepUpOverBps: 4_500_000, // (was 5: Chrome reports at most ~5.1–5.6 at the 720p cap)
      stepUpAfterMs: 5_000,
      stepUpNotBeforeMs: 6_000,
      stepDownUnderBps: 4_000_000,
      stepDownAfterMs: 3_000,
      stepUpHoldMs: 10_000,
      qualityProbeBps: 6_000_000, // #84 P11: a call stuck at 720p asks again (the owner, 2026-12-24)
      qualityProbeAfterMs: 10_000,
      qualityProbeMs: 3_000,
      qualityProbeBackoffMs: 20_000, // (then doubled)
      qualityProbes: 3,
      sizeLabelMs: 3_000,
      maxIceRestarts: 3,
      maxPartnerSessionsPerMinute: 5,
      // Doodle (#80 P6, P8, P10, P12)
      doodleLiveMessagesPerSecond: 20,
      doodleLivePointsPerSecond: 120,
      doodleMaxStrokePoints: 5000,
      doodleActionsPerSecond: 20,
      doodleActionPointsPerWindow: 20_000, // finished strokes' points, per 10 s (review)
      doodleActionPointsWindowMs: 10_000,
      doodleUndoDepth: 100,
      doodleKeptActions: 200,
      doodleKeptBytes: 16_777_216, // 16 MiB
      doodleWaitingActions: 300,
      doodleNumberedIdsKept: 500, // the guest ids the host remembers (review)
      doodleCatchUpBytes: 8_388_608, // 8 MiB
      doodleCatchUpsPerHour: 4,
      doodleCatchUpStallMs: 15_000, // a catch-up that never comes: Try again (review)
      doodleRequestsPerSecond: 1,
      doodleCutOffFactor: 2,
      doodleHeavyBurstBytes: 4_194_304, // 4 MiB (part 2)
      doodleHeavyBytesPerMinute: 1_048_576, // 1 MiB (part 2)
      doodleMessageChars: 32_768, // a 5,000-point stroke is ~26.7 KB of text
      doodleChunkBytes: 16_384,
      doodleBufferBytes: 1_048_576,
      doodleCopyWriteGapMs: 1000,
      doodleCopyMaxAgeMs: 28_800_000, // 8 h
      doodlePointerPerSecond: 20,
      // Doodle part 2 (#82): the pixels
      doodleAreaBytes: 240 * 1024,
      doodlePictureBytes: 2 * 1024 * 1024,
      doodlePictureMaxW: 1600,
      doodlePictureMaxH: 1200,
      doodleFileBytes: 20 * 1024 * 1024,
      doodleFilePixels: 40_000_000,
      doodleWaitingHeavyBytes: 8 * 1024 * 1024,
      doodlePartnerAreasPerSecond: 5, // the owner, 2026-12-23
      doodlePartnerAreaBurst: 5,
      // Later PRs
      turnMonthlyCutoffGb: 900,
      turnCredentialTtlSeconds: 7200, // 2 h
      turnCredentialRequestsPerHour: 5,
    });
  });
});

describe("#84 P11: a probe's cap is over the step-up (Chrome measures again only up to its cap)", () => {
  it("over 4.5 Mbit/s, with room, and over 1080p's own cap", () => {
    expect(LIMITS.qualityProbeBps).toBeGreaterThanOrEqual(LIMITS.stepUpOverBps * 1.25);
    expect(LIMITS.qualityProbeBps).toBeGreaterThan(LIMITS.callBitrate1080Bps);
  });
});
