/**
 * Abuse guardrails, in one place so they're easy to review and tweak. See SECURITY.md and docs/DESIGN.md §8.
 *
 * Limits are layered: what a normal person might ever see is counted per DEVICE (an anonymous random ID
 * stored in their browser), so people sharing a network (schools, offices, mobile carriers) don't affect
 * each other. A much more generous per-network backstop (an IPv4 address; for IPv6 its household, floor and
 * building: #40) stops one machine pretending to be many devices. Creating rooms also needs a Turnstile bot
 * check, each room's awake time is capped, and the brake (#40) stops new rooms and code checks near the day's
 * free allowances.
 */
export const LIMITS = {
  // --- Creating rooms ---
  /** Rooms one device can create per 24 hours. */
  roomsCreatedPerDevicePerDay: 30,
  /**
   * Backstop: rooms one IP address (or IPv6 /64, with 4× per /56 and 20× per /48: #40) can create per 24
   * hours. Every create already needs a
   * Turnstile check, so this only stops paid CAPTCHA-solving farms; it's high so big shared networks
   * (campuses, offices, mobile carriers) never notice.
   */
  roomsCreatedPerIpPerDay: 2000,

  // --- Wrong room codes ---
  /**
   * Wrong codes a device may try. The last one triggers the block. Counted per device AND network together (#40),
   * so a stranger who learns your device ID can't lock you out from elsewhere.
   */
  wrongCodesPerDevice: 5,
  /** Wrong codes are counted over this window, starting from the first wrong code. */
  wrongCodeWindowMs: 15 * 60 * 1000,
  /** How long a device is blocked after too many wrong codes. */
  wrongCodeBlockMs: 15 * 60 * 1000,
  /** Show "N attempts left" once this many (or fewer) remain. */
  showAttemptsLeftAt: 3,
  /**
   * Per-network backstop for ALL code checks (right, wrong, or old codes), allow → challenge → block. Up to
   * `codeChecksPerIpBeforeChallenge` per window need nothing extra; after that each check needs a passed
   * Turnstile check (real people pass, scripts can't; asking for one writes nothing, #40); past
   * `codeChecksPerIpHardLimit` checks are refused; and at most `codeChecksPerNetworkPerMinute` a minute. Counting
   * every check (not just wrong ones) stops a script hammering one known code to burn the free tier. People
   * who've had a seat reconnect and reload with a rejoin pass (within `rejoinsPerDevicePerRoom`), so these
   * limits don't touch them; on a busy shared network, a first join may need the quick human check.
   */
  codeChecksPerIpBeforeChallenge: 50,
  codeChecksPerIpHardLimit: 200,
  codeCheckIpWindowMs: 10 * 60 * 1000,
  /**
   * Reconnects (and reloads) per device per booth using its rejoin pass, a minute (#48 P4: counted in Cloudflare's
   * memory, the REJOINS binding in apps/realtime/wrangler.jsonc, so they write nothing). Bad internet makes up to 8
   * tries in 45 s; past this, a normal (counted) check, so a script that was seated once can't reconnect for free.
   */
  rejoinsPerDevicePerRoom: 20,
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
  /**
   * How long a room stays open with nobody in it (covers reloads and reconnects). A room closed for being busy
   * (#40) counts as empty only from when it opens again, so it's still there to come back to.
   */
  emptyRoomTtlMs: 5 * 60 * 1000,
  /** A room closes this long after it was created. */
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
  /**
   * Alone on Done, Back to lobby (which starts a new round and clears this one's photos) waits this long after your
   * partner's connection dropped (#42 P13): a Wi-Fi blip doesn't wipe their photos before they download.
   */
  partnerDropWaitMs: 30 * 1000,
  /** A new connection must say hello (name, seat key) within this time. */
  helloTimeoutMs: 10 * 1000,
  /**
   * After a room ends, its old code is remembered this long as "ended", so an old link gets a clear message
   * instead of counting as a wrong guess (and the code isn't reused meanwhile).
   */
  retiredCodeTtlMs: 24 * 60 * 60 * 1000,
  /** Minimum time between name changes (stops a partner's screen being spammed). */
  nameChangeIntervalMs: 1000,
  /** Minimum time between one person's colour changes (#20 P21: the panel sends the last one clicked). */
  colourChangeGapMs: 250,
  /** The same for each person's own activity pick (#30 P15) and their local time setting (#30 P11). */
  pickChangeGapMs: 250,
  timeChangeGapMs: 250,
  /** Random (#30 P17): one roll per room every 3 s (either of you). */
  rollGapMs: 3000,

  /**
   * Code checks per network per minute (#40 P2), on top of the 10-minute limits above: a script can't use the
   * 50 free checks in one burst. #48 P2: also in Cloudflare's memory (CHECKS, and 20× per IPv6 /48: CHECKS_WIDE),
   * checked before any counter object, together with connections without a pass.
   */
  codeChecksPerNetworkPerMinute: 30,
  /**
   * Code checks per network per day (the user, after the #40 review): wrong-code checks under the free 50 still
   * cost ~2 writes each, so without it a handful of addresses could use up the day's writes. A couple uses 2–5;
   * reloads and reconnects with a rejoin pass don't count. #48 P5: past it, each check needs a passed bot check
   * (not refused: a phone network's other people still get in). The logs show if real networks hit it.
   */
  codeChecksPerNetworkPerDay: 500,

  // --- Bot checks (#40 P2) ---
  /**
   * Bot checks that FAIL (a made-up answer), per network a minute (#48 P1: in Cloudflare's memory, BOT_FAILS, so
   * they write nothing; 200 per IPv6 /48: BOT_FAILS_WIDE). Over it, that network needs a passed bot check for each
   * code check and new room for 10 minutes (one write; its made-up answers are refused and not counted again, so
   * real people there still get through). A MISSING bot check isn't counted: it's the website's normal first try
   * on a busy network. (No per-device count since #48: made-up device IDs dodged it, and anyone with your device ID
   * could stop you everywhere.)
   */
  failedBotChecksPerNetworkPerMinute: 10,
  failedBotChecksPerBuildingPerMinute: 200,
  failedBotCheckBlockMs: 10 * 60 * 1000,

  // --- IPv6 (#40 P4) ---
  /**
   * An IPv6 network's counters are kept for its household (/64, the limits here), its floor (/56, this many times
   * them) and its building (/48). Over the floor or building limit, a code check needs the bot check, a room or a
   * connection without a pass is refused, and failed bot checks block it. IPv4: one counter (the address).
   */
  ipv6FloorScale: 4,
  ipv6BuildingScale: 20,

  // --- Connections and messages ---
  /**
   * WebSocket connections per network, per minute and per day (#40 P3). Connections with a pass (just checked the
   * code, or back in your own booth) aren't counted.
   */
  connectionsPerIpPerMinute: 30,
  /**
   * #48 P6: checks of a FULL booth's code (and connections without a pass) by people without a seat in it, an hour.
   * Kept apart from the couple's own awake time, so strangers can't close a booth; past it, they're told it's busy.
   * While a seat is free they're never refused for this (your partner must always be able to join).
   */
  roomVisitorChecksPerHour: 30,
  connectionsPerNetworkPerDay: 2000,
  /** Messages per connection: sustained rate and short burst. */
  messagesPerSecond: 20,
  messageBurst: 50,
  /** Max size of one realtime message. */
  maxMessageBytes: 16 * 1024,
  /**
   * Messages per SEAT per hour, kept in memory (no storage writes), and kept across reconnects to that seat.
   * Cloudflare counts every 20 incoming messages as 1 request, so this caps a booth at 2 × 1,000 / 20 = ~100
   * requests an hour. A normal date uses a few hundred messages in total (video setup is ~20–60 per
   * connection). Over the limit, that seat's connection is closed (and the website doesn't auto-reconnect).
   */
  seatMessagesPerHour: 1000,
  /** Times one seat may sit down (join, reconnect, reload) per hour (#40 P3): a reconnect loop costs writes. */
  seatingsPerSeatPerHour: 60,
  /**
   * Server time a ROOM may use (#40 P1, replacing #11's wake-ups per seat, which a message every 9 s never
   * triggered). Each message the room receives counts the time since the room's previous one, at most
   * `awakeGapMs` (a quiet room sleeps after ~10 s, costing nothing). Server time (13,000 GB-s a day) is the
   * tightest free allowance: one room awake for an hour uses ~450 GB-s. Past either limit the room closes its
   * connections and turns people away until the window ends ("This room has been very busy").
   */
  roomAwakeMsPerHour: 20 * 60 * 1000,
  roomAwakeMsPerDay: 60 * 60 * 1000,
  /**
   * Booth changes (layout, Swap sides) closer together than this are ignored: nobody can flicker their partner's
   * screen, and two people clicking at the same instant can't fight (the first one wins).
   */
  boothChangeGapMs: 500,
  /** The longest a message keeps a room awake (#40 P1): roughly how long Cloudflare keeps a quiet room in memory. */
  awakeGapMs: 10 * 1000,

  // --- The brake (#40 P5) ---
  /**
   * Once Cloudflare's own figures for today reach this share of any free allowance, no new rooms or code checks
   * until 00:00 UTC (dates in progress carry on). The figures are read at most every `brakeReadEveryMs`.
   */
  brakeAt: 0.9,
  /**
   * #44 P5: requests a minute from one address before Cloudflare's built-in limiter refuses them, in front of
   * everything (set in apps/realtime/wrangler.jsonc; this is the number the docs and tests refer to). #48 P3: 60
   * (was 300): the day's 100,000 is about 70 a minute, so one address alone can't use it up. A date is about 6
   * (create 3, join 3; the call itself 0); the busiest real minute found is about 20 (two people on one Wi-Fi both
   * reconnecting); a script makes thousands. Per IPv6 /48: `floodPerBuildingPerMinute`.
   */
  floodPerAddressPerMinute: 60,
  floodPerBuildingPerMinute: 300,
  brakeReadEveryMs: 5 * 60 * 1000,
  /** The free allowances (Cloudflare Workers Free, per day; verified 2026-12-12). */
  freeRequestsPerDay: 100_000,
  freeGbSecondsPerDay: 13_000,
  freeRowsWrittenPerDay: 100_000,

  // --- The shoot (#17) ---
  /**
   * A photo counts only if a stop (Stop, a dropout) came at least this long after its moment, so a stop right at
   * the click can't leave one of you with a photo the other doesn't have.
   */
  photoGraceMs: 1000,
  /**
   * #80: a camera off that stopped the shoot, then that person gone within this long, is told as them leaving (a page
   * closing can end its camera a moment before its connection closes).
   */
  cameraOffThenLeftMs: 2000,
  /** No Swap sides in the last second before a photo (nobody caught mid-move; both screens agree on sides). */
  swapLockMs: 1000,

  // --- Photos sent to your partner (#18), straight between the two browsers ---
  /** Max size of one photo (a half is ~0.2–0.5 MB). Bigger: the sender is cut off. */
  maxPhotoBytes: 2 * 1024 * 1024,
  /** Copies of one photo accepted in all: the first, and one resend after a dropout. */
  maxPhotoCopies: 2,
  /** A photo's largest size, in pixels (a half is up to 960×1080). */
  maxPhotoWidth: 1920,
  maxPhotoHeight: 1080,
  /** The pieces a photo is sent in (bytes), and how much may wait in the channel before sending pauses. */
  photoChunkBytes: 16 * 1024,
  photoBufferBytes: 1024 * 1024,

  // --- Video (setup messages between the two browsers; the video itself never touches our servers) ---
  /** Max size of a video "session description" (offer/answer). Real ones are 2–8 KB. */
  maxSdpBytes: 12 * 1024,
  /** Max length of one network-path candidate line. Real ones are under 300 characters. */
  maxCandidateLength: 1024,
  /**
   * Call quality (#38). Direct video costs nothing, so these are for smoothness, not cost. A call starts at 720p
   * (capped at 2.5 Mbit/s, the browsers' own default) and steps up to 1080p (4 Mbit/s) once the browser says it
   * can send over 4.5 Mbit/s for 5 s in a row, never in a new or reconnected call's first 6 s; it steps back down
   * after 3 s under 4 Mbit/s, then waits 10 s before stepping up again (the 4–4.5 gap and the wait stop
   * flip-flops: each step makes the camera switch size). Phones stay at 720p. The label for a step shows 3 s.
   * Measured: at the 720p cap Chrome reports at most ~5.1–5.6 Mbit/s (about 2.2× what it sends), so the step-up
   * must stay well under that.
   */
  callBitrate720Bps: 2_500_000,
  callBitrate1080Bps: 4_000_000,
  stepUpOverBps: 4_500_000,
  stepUpAfterMs: 5_000,
  stepUpNotBeforeMs: 6_000,
  stepDownUnderBps: 4_000_000,
  stepDownAfterMs: 3_000,
  stepUpHoldMs: 10_000,
  /**
   * #84 P11 (the owner, 2026-12-24): Chrome's estimate settles once, early, then stays put while the call sends less
   * than its cap; settling under the step-up kept a fast call at 720p for good. A call stuck at 720p (the estimate
   * between the 720p cap and the step-up) asks again: the cap goes up to 6 Mbit/s for 3 s, at the same 720p size, and
   * the usual rule decides. (Chrome measures again only up to a cap above what it already estimates: 1080p's 4 Mbit/s
   * left an estimate of 4.2–4.3 stuck, 3 calls in 30 on CI; 6 is over the 4.5 step-up with room.) From 10 s in, at
   * most 3 times a call, each 20 s, then 40 s, after the last; never on a relay or a phone, nor after a step down or
   * the camera refusing 1080p. At most (6 - 2.5) Mbit/s × 3 s ≈ 1.3 MB more each time, directly between the
   * browsers: under 4 MB a call.
   */
  qualityProbeBps: 6_000_000,
  qualityProbeAfterMs: 10_000,
  qualityProbeMs: 3_000,
  qualityProbeBackoffMs: 20_000,
  qualityProbes: 3,
  sizeLabelMs: 3_000,
  /** Automatic video reconnects (ICE restarts) per video connection, in total; then "Try again". */
  maxIceRestarts: 3,
  /** New video sessions accepted from a partner per minute (each makes your browser rebuild the call). */
  maxPartnerSessionsPerMinute: 5,

  // --- Doodle (#80) ---
  // The drawing goes straight between the two browsers (a data channel), never through the room. Each browser keeps
  // to these when it sends and counts what arrives; a partner past `doodleCutOffFactor` × any of them is cut off for
  // the rest of that connection (P12). None of these cost us anything: they keep an honest page small and fast.
  /** Live strokes and the pointer, a second: messages and points (P6, P12). */
  doodleLiveMessagesPerSecond: 20,
  doodleLivePointsPerSecond: 120,
  /** The most points one stroke has; a longer one is finished and a new one carries on from its last point. */
  doodleMaxStrokePoints: 5000,
  /** Finished actions a second (P12). */
  doodleActionsPerSecond: 20,
  /**
   * The points in finished actions (strokes), per 10 s (P12; a review found they weren't counted at all). Pointer
   * events come at most ~240 a second, so an honest fast drawer finishes at most ~2,400 new points in 10 s, plus one
   * stroke of up to 5,000 begun before: ~7,400. 20,000 is well clear of that; past 40,000 (twice) is cut off, so a
   * modified partner can't freeze your page with strokes. (A catch-up's burst is free: P10.)
   */
  doodleActionPointsPerWindow: 20_000,
  doodleActionPointsWindowMs: 10_000,
  /** How far back Undo goes: your last 100 actions (P8, D4). Older ones are flattened into the page. */
  doodleUndoDepth: 100,
  /** The actions kept to catch a partner up after a reload or drop (P10); further back, one whole page. */
  doodleKeptActions: 200,
  doodleKeptBytes: 16 * 1024 * 1024,
  /** Actions that may wait while your partner is away (P10, D3); then the tools wait. */
  doodleWaitingActions: 300,
  /**
   * The host remembers this many of the guest's ids it numbered last (in its device copy too), so a copy the guest
   * sends again after the host reloaded gets its number back instead of a second one (P10). A guest resends at most
   * its 300 waiting actions, so 500 is plenty.
   */
  doodleNumberedIdsKept: 500,
  /** A whole-page catch-up (a PNG of the drawing: its raw pixels are 7.68 MB, so it always fits). */
  doodleCatchUpBytes: 8 * 1024 * 1024,
  /** Whole-page catch-ups from one person: 1 each time the channel opens, and 4 an hour. */
  doodleCatchUpsPerHour: 4,
  /**
   * While catching up, how long with nothing arriving before giving up on it: "Couldn't connect…" with Try again
   * (P10: a page that can't come, the 5th in an hour or one that couldn't be made, is never waited for forever).
   * A slow page's chunks keep it going.
   */
  doodleCatchUpStallMs: 15_000,
  /** Requests (Clear, Paper: part 3), a second. */
  doodleRequestsPerSecond: 1,
  /** A partner past this many times any limit is cut off (P12). */
  doodleCutOffFactor: 2,
  /** The heavy things (fills, cuts, pictures, lifts: part 2): 4 MB at once, then 1 MB a minute. */
  doodleHeavyBurstBytes: 4 * 1024 * 1024,
  doodleHeavyBytesPerMinute: 1024 * 1024,
  /**
   * The longest text message on the channel. A stroke of 5,000 points is ~26.7 KB of text (4 bytes a point, in
   * base64), so 32 KB: 16 KB would refuse the spec's longest stroke.
   */
  doodleMessageChars: 32 * 1024,
  /** The pieces a whole page is sent in (bytes), and how much may wait in the channel before sending pauses. */
  doodleChunkBytes: 16 * 1024,
  doodleBufferBytes: 1024 * 1024,
  /** The device copy (P10, D6): written at most once a second; kept at most 8 hours (a room's longest life). */
  doodleCopyWriteGapMs: 1000,
  doodleCopyMaxAgeMs: 8 * 60 * 60 * 1000,
  /** Your pointer's position, a second, at most (it counts as live, above). */
  doodlePointerPerSecond: 20,
  // --- Doodle part 2 (#82): the pixels ---
  /** An area (a fill's or a wand's pixels) on the wire, at most (a 1-bit mask of the page is 240,000 bytes). */
  doodleAreaBytes: 240 * 1024,
  /** A picture on the wire (pasted, or a lifted selection), at most (P18, P19). */
  doodlePictureBytes: 2 * 1024 * 1024,
  /** A picture arriving: its header's size at most the page's own (P19). */
  doodlePictureMaxW: 1600,
  doodlePictureMaxH: 1200,
  /** A file you add: at most 20 MB, at most 40 megapixels by its header, before it's opened (P19). */
  doodleFileBytes: 20 * 1024 * 1024,
  doodleFilePixels: 40_000_000,
  /** Your waiting actions' pixels (areas and pictures), at most: then the pixel tools wait (#82). */
  doodleWaitingHeavyBytes: 8 * 1024 * 1024,
  /**
   * A partner's pixel-area actions (fills, cuts and moves: each one reads an area on your screen) go on your page at
   * most this many a second, after a burst of this many at once (a token bucket); more wait in order and go on as the
   * budget allows (the owner, 2026-12-23). What waits is at most `doodleWaitingActions` and `doodleWaitingHeavyBytes`.
   */
  doodlePartnerAreasPerSecond: 5,
  doodlePartnerAreaBurst: 5,

  // --- Later PRs ---
  /** Stop handing out TURN relay credentials past this much monthly egress. */
  turnMonthlyCutoffGb: 900,
  /** TURN credential lifetime and refresh cap. */
  turnCredentialTtlSeconds: 2 * 60 * 60,
  turnCredentialRequestsPerHour: 5,
} as const;
