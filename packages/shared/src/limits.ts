/**
 * Abuse guardrails, in one place so they're easy to review and tweak.
 * Numbers match the limits agreed in planning; see README "Guardrails".
 * Not all of these are enforced yet — each feature PR wires up the ones it needs.
 */
export const LIMITS = {
  /** #1 Rooms one IP address can create per day (UTC). */
  roomsCreatedPerIpPerDay: 30,
  /** #3 Wrong room-code attempts per IP before a temporary block. */
  failedJoinsPerWindow: 10,
  failedJoinWindowMs: 10 * 60 * 1000,
  failedJoinBlockMs: 15 * 60 * 1000,
  /** #4 People per room. Photobooth uses 2; the server supports up to 4. */
  defaultMaxParticipants: 2,
  absoluteMaxParticipants: 4,
  /** #5 WebSocket connection attempts per IP per minute. */
  connectionsPerIpPerMinute: 30,
  /** #6 Messages per connection: sustained rate and short burst. */
  messagesPerSecond: 20,
  messageBurst: 50,
  /** #7 Max size of one realtime message. */
  maxMessageBytes: 16 * 1024,
  /** #8 How long an empty room stays open for reconnects. */
  emptyRoomTtlMs: 10 * 60 * 1000,
  /** #9 Max length of one session before a one-click rejoin. */
  maxSessionMs: 8 * 60 * 60 * 1000,
  /** #11 Stop handing out TURN relay credentials past this much monthly egress. */
  turnMonthlyCutoffGb: 900,
  /** #12 TURN credential lifetime and refresh cap. */
  turnCredentialTtlSeconds: 2 * 60 * 60,
  turnCredentialRequestsPerHour: 5,
  /** #13 Video call bitrate cap (~720p). Photos are captured separately at full resolution. */
  maxVideoBitrateBps: 2_000_000,
  /** #16 Max size of one photo sent between partners. */
  maxPhotoBytes: 5 * 1024 * 1024,
} as const;
