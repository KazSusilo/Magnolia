/**
 * Abuse guardrails, in one place so they're easy to review and tweak. See SECURITY.md and docs/DESIGN.md §8.
 *
 * Limits are layered: what a normal person might ever see is counted per DEVICE (an anonymous random ID
 * stored in their browser), so people sharing a network (schools, offices, mobile carriers) don't affect
 * each other. A much more generous per-IP backstop stops one machine pretending to be many devices.
 * Creating rooms also needs a Turnstile bot check.
 */
export const LIMITS = {
  // --- Creating rooms ---
  /** Rooms one device can create per 24 hours. */
  roomsCreatedPerDevicePerDay: 30,
  /**
   * Backstop: rooms one IP address (or IPv6 /64) can create per 24 hours. Every create already needs a
   * Turnstile check, so this only stops paid CAPTCHA-solving farms; it's high so big shared networks
   * (campuses, offices, mobile carriers) never notice.
   */
  roomsCreatedPerIpPerDay: 2000,

  // --- Wrong room codes ---
  /** Wrong codes a device may try. The last one triggers the block. */
  wrongCodesPerDevice: 5,
  /** Wrong codes are counted over this window, starting from the first wrong code. */
  wrongCodeWindowMs: 15 * 60 * 1000,
  /** How long a device is blocked after too many wrong codes. */
  wrongCodeBlockMs: 15 * 60 * 1000,
  /** Show "N attempts left" once this many (or fewer) remain. */
  showAttemptsLeftAt: 3,
  /**
   * Per-network backstop for ALL code checks (right, wrong, or old codes), allow → challenge → block. Up to
   * `codeChecksPerIpBeforeChallenge` per window need nothing extra; after that each check needs a Turnstile
   * token (real people pass, scripts can't); past `codeChecksPerIpHardLimit` checks are refused. Counting
   * every check (not just wrong ones) stops a script hammering one known code to burn the free tier. People
   * who've had a seat reconnect and reload with a rejoin pass (within `rejoinsPerDevicePerRoom`), so these
   * limits don't touch them; on a busy shared network, a first join may need the quick human check.
   */
  codeChecksPerIpBeforeChallenge: 50,
  codeChecksPerIpHardLimit: 200,
  codeCheckIpWindowMs: 10 * 60 * 1000,
  /**
   * Reconnects (and reloads) per device per booth using its rejoin pass, per window. A couple on bad Wi-Fi
   * might use a handful; past this, they fall back to a normal (counted) check, so a script that was seated
   * once can't reconnect thousands of times for free.
   */
  rejoinsPerDevicePerRoom: 20,
  rejoinWindowMs: 10 * 60 * 1000,
  /** After a successful check, the device may open that room's WebSocket within this time without re-checking. */
  joinPassMs: 2 * 60 * 1000,
  /**
   * A seated connection that hasn't been heard from (not even a keep-alive) for this long is treated as gone,
   * freeing its seat. Clients ping every 25 s; background tabs may slow that to once a minute.
   */
  staleSeatMs: 90 * 1000,

  // --- Rooms ---
  /** People per room. Photobooth uses 2; the server supports up to 4. */
  defaultMaxParticipants: 2,
  absoluteMaxParticipants: 4,
  /** How long a room stays open with nobody in it (covers refreshes and reconnects). */
  emptyRoomTtlMs: 5 * 60 * 1000,
  /** A room closes this long after it was created. Refreshing the room keeps the original start time. */
  maxSessionMs: 8 * 60 * 60 * 1000,
  /**
   * The browser forgets a room's seat key after this long away from the room (it's renewed with every
   * keep-alive while you're in it). Longer than an empty room lasts (so roles can't swap), short enough that
   * on a shared computer the next person can't take your seat hours later. Browser-side only: costs nothing.
   */
  seatKeyIdleMs: 30 * 60 * 1000,
  /**
   * The lobby's "Rejoin your booth" card shows this long after you were last in the booth: no longer than an
   * empty booth lasts, so it (almost) never points at a booth that has closed. Browser-side only: no cost.
   */
  rejoinCardMs: 5 * 60 * 1000,
  /** A new connection must say hello (name, seat key) within this time. */
  helloTimeoutMs: 10 * 1000,
  /**
   * After a room is refreshed or ends, its old code is remembered this long as "refreshed"/"ended", so an
   * old link gets a clear message instead of counting as a wrong guess (and the code isn't reused meanwhile).
   */
  retiredCodeTtlMs: 24 * 60 * 60 * 1000,
  /** "Refresh room" (remove others + new code) per original room. */
  maxRoomRefreshes: 5,
  /** Minimum time between name changes (stops a partner's screen being spammed). */
  nameChangeIntervalMs: 1000,

  // --- Bot checks ---
  /** Failed Turnstile checks one IP may make per window before we stop even calling Turnstile. */
  failedBotChecksPerIp: 20,
  failedBotCheckWindowMs: 10 * 60 * 1000,

  // --- Connections and messages ---
  /** WebSocket connection attempts per IP per minute. */
  connectionsPerIpPerMinute: 30,
  /** Messages per connection: sustained rate and short burst. */
  messagesPerSecond: 20,
  messageBurst: 50,
  /** Max size of one realtime message. */
  maxMessageBytes: 16 * 1024,

  // --- Later PRs ---
  /** Stop handing out TURN relay credentials past this much monthly egress. */
  turnMonthlyCutoffGb: 900,
  /** TURN credential lifetime and refresh cap. */
  turnCredentialTtlSeconds: 2 * 60 * 60,
  turnCredentialRequestsPerHour: 5,
  /** Video call bitrate cap (~720p). Photos are captured separately at full resolution. */
  maxVideoBitrateBps: 2_000_000,
  /** Max size of one photo sent between partners. */
  maxPhotoBytes: 5 * 1024 * 1024,
} as const;
