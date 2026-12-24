import { z } from "zod";
import { MAX_NAME_LENGTH } from "./names";
import { LIMITS } from "./limits";
import { CardDateSchema, FrameSchema } from "./frames";
import { ColourIdSchema } from "./colours";
import { ActivityIdSchema, RollTabSchema, TimeOffsetSchema } from "./lobby";
import { ColourSettingsSchema, HsbSchema, MAX_ROUNDS } from "./colourMatch";
import { GuessSchema } from "./suitYourself";
import { DIALED_MAX_ROUNDS, DialedSettingsSchema, PitchSchema } from "./dialedIn";
import { STACKED_ROUNDS, StackedCountSchema, StackedSettingsSchema } from "./stacked";
import {
  BoothStateSchema,
  CardSchema,
  LayoutIdSchema,
  MAX_SLOTS,
  PhotoIndexSchema,
  ShootSettingsSchema,
} from "./booth";

/**
 * Messages over the room's WebSocket. Every message is validated with these schemas on both ends, so a
 * malformed or malicious message is rejected instead of crashing anything. Activities add their own later.
 */
export const RoleSchema = z.enum(["host", "guest"]);
export type Role = z.infer<typeof RoleSchema>;

export const PeerSchema = z.object({
  role: RoleSchema,
  /** "" when the person didn't give a name. */
  name: z.string().max(MAX_NAME_LENGTH),
});
export type Peer = z.infer<typeof PeerSchema>;

/**
 * The secret for your seat in a room, so you get the same seat back after a dropped connection. Kept in
 * your browser for that room; sent only inside the `hello` message, never in a URL. Joining from a new
 * device (no key) gives you an empty seat and a new key, and that seat's old key stops working.
 */
export const SeatKeySchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/**
 * Video setup messages, passed by the room from one browser to the other (the video itself goes directly
 * between the two browsers, never through our servers). Strictly shaped and size-capped: the room re-sends only
 * the parsed fields, so nothing unexpected reaches the partner.
 */
/** Which video session a setup message belongs to (a new one each time a browser starts over). */
const CallSessionSchema = z.string().regex(/^[A-Za-z0-9]{8,32}$/);
/** A session description (offer/answer) and a network-path candidate: the call's and Doodle's (#80 P11) alike. */
const DescriptionSchema = z.object({
  type: z.enum(["offer", "answer"]),
  sdp: z.string().min(1).max(LIMITS.maxSdpBytes),
});
const CandidateSchema = z
  .object({
    candidate: z.string().max(LIMITS.maxCandidateLength),
    sdpMid: z.string().max(64).nullable().optional(),
    sdpMLineIndex: z.number().int().min(0).max(15).nullable().optional(),
    usernameFragment: z.string().max(256).nullable().optional(),
  })
  .nullable();

export const SignalSchema = z.discriminatedUnion("kind", [
  /** "Here's my video setup" (offer) / "here's mine back" (answer). */
  z.object({
    kind: z.literal("description"),
    session: CallSessionSchema,
    description: DescriptionSchema,
  }),
  /** "You might reach me this way." `null` = no more paths. */
  z.object({
    kind: z.literal("candidate"),
    session: CallSessionSchema,
    candidate: CandidateSchema,
  }),
  /**
   * Whether my camera / mic are on (so your screen can show "camera off" or a muted icon). Also the first
   * message of every new video session: it tells the partner which session to listen to.
   */
  z.object({
    kind: z.literal("media"),
    session: CallSessionSchema,
    camera: z.boolean(),
    mic: z.boolean(),
    /** False if they have no microphone (none, or blocked): show no mic icon for them. Missing = they have one. */
    hasMic: z.boolean().optional(),
  }),
  /**
   * Doodle's own data-only connection (#80 P11), set up like the call: "I'm here, start one with me", then the
   * same descriptions and candidates. The room passes these on only while you're both in Doodle.
   */
  z.object({ kind: z.literal("doodle-hello"), session: CallSessionSchema }),
  z.object({
    kind: z.literal("doodle-description"),
    session: CallSessionSchema,
    description: DescriptionSchema,
  }),
  z.object({
    kind: z.literal("doodle-candidate"),
    session: CallSessionSchema,
    candidate: CandidateSchema,
  }),
]);
export type Signal = z.infer<typeof SignalSchema>;

export const ServerMessageSchema = z.discriminatedUnion("type", [
  /** Sent once you have a seat. `seatKey` is included when you were given a new one: keep it for this room. */
  z.object({
    type: z.literal("welcome"),
    you: PeerSchema,
    peers: z.array(PeerSchema),
    maxParticipants: z.number().int().min(1),
    seatKey: SeatKeySchema.optional(),
    /** The booth's current layout and sides. */
    booth: BoothStateSchema,
    /** The room's clock when this was sent (the countdown runs on it). */
    at: z.number(),
    /** #52 P5: the booth's random ID for the stats (never the code), and when the booth opened (room clock). */
    boothId: z.string().optional(),
    openedAt: z.number().optional(),
    /**
     * #75 P3: a fast room's game clock (only ever on the browser tests' own servers): game time runs `speed` times
     * faster than the room's clock from `origin`. Absent: real speed.
     */
    clock: z.object({ speed: z.number(), origin: z.number() }).optional(),
  }),
  /**
   * Someone took a seat. `takeover`: they joined without that seat's key while it had belonged to someone
   * (a new device, or a stranger with the code): the website asks you to turn your camera on again.
   */
  z.object({ type: z.literal("peer-joined"), peer: PeerSchema, takeover: z.boolean().optional() }),
  z.object({ type: z.literal("peer-updated"), peer: PeerSchema }),
  z.object({ type: z.literal("peer-left"), role: RoleSchema }),
  /** The booth's layout or sides changed (the whole state, and who changed it). */
  z.object({ type: z.literal("booth"), booth: BoothStateSchema, by: RoleSchema, at: z.number() }),
  /** A video setup message from your partner. */
  z.object({ type: z.literal("signal"), from: RoleSchema, signal: SignalSchema }),
  z.object({
    type: z.literal("error"),
    code: z.enum(["bad-message", "rate-limited", "not-allowed"]),
    message: z.string(),
    /** What was refused (#20), so the browser can put it back: your colour, your name, the activity. */
    about: z.enum(["colour", "name", "activity", "layout", "frame", "settings", "time"]).optional(),
  }),
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

/** A Colour Match round: 0 = the first (#55). */
const RoundIndexSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_ROUNDS - 1);
/** A Dialed In round: 0 = the first; up to 9 rounds (#63 P6). */
const DialedRoundSchema = z
  .number()
  .int()
  .min(0)
  .max(DIALED_MAX_ROUNDS - 1);
/** A Stacked round: 0 = the first; 10 rounds (#68 P2). */
const StackedRoundSchema = z
  .number()
  .int()
  .min(0)
  .max(STACKED_ROUNDS - 1);

const NameSchema = z.string().max(200); // cleaned and capped on the server; this just bounds the input

export const ClientMessageSchema = z.discriminatedUnion("type", [
  /** Must be the first message after connecting. Include `seatKey` if you have one for this room. */
  z.object({
    type: z.literal("hello"),
    name: NameSchema,
    seatKey: SeatKeySchema.optional(),
    /** The colour this browser remembers (#20 P16); the room may give you another if it's taken (P14). */
    // (#40 P8: a colour the room no longer has, e.g. Yellow removed in #36, is ignored instead of refusing hello.)
    colour: ColourIdSchema.optional().catch(undefined),
    /** Your local time (#30 P11): your UTC offset in minutes, or null to not show it. */
    offset: TimeOffsetSchema.nullable().optional(),
  }),
  /** Your local time (#30 P11): any time, your own only. */
  z.object({ type: z.literal("set-time"), offset: TimeOffsetSchema.nullable() }),
  /**
   * Random (#30 P17): the room chooses for you both. #67 P4: from the tab it was pressed in (All when not said, as an
   * older page sends it); nothing else is read from this message.
   */
  z.object({ type: z.literal("roll"), tab: RollTabSchema.default("all") }),
  /** Your name (#20 P10: only in the lobby). */
  z.object({ type: z.literal("set-name"), name: NameSchema }),
  /** Your colour (#20 P12: only your own, only in the lobby, never your partner's). */
  z.object({ type: z.literal("set-colour"), colour: ColourIdSchema }),
  /** The lobby (#30 P15): your own pick (both see it); it starts when you both pick the same and press Ready. */
  z.object({ type: z.literal("set-activity"), activity: ActivityIdSchema }),
  /** A video setup message for your partner (only sent on if you're seated and they are too). */
  z.object({ type: z.literal("signal"), signal: SignalSchema }),
  z.object({ type: z.literal("leave") }),
  /** Choose the strip layout (either person; both see it). */
  z.object({ type: z.literal("set-layout"), layout: LayoutIdSchema }),
  /** Swap who's on the left, on both screens. */
  z.object({ type: z.literal("swap-sides") }),
  /**
   * Ready (or not) to move on from this step; when both are, you both move on. Says which layout you saw, so a
   * Ready can't land on one your partner switched to a split-second earlier.
   */
  z.object({
    type: z.literal("set-ready"),
    ready: z.boolean(),
    layout: LayoutIdSchema,
    /** In the lobby (#20 P3): the activity you saw (a Ready for one your partner switched away from doesn't count). */
    activity: ActivityIdSchema.optional(),
    /** On the Shoot step: the settings you saw (a Ready for settings your partner just changed doesn't count). */
    shoot: ShootSettingsSchema.optional(),
    /** On Pick: the card you saw (a Next for a card your partner just changed doesn't count). */
    pick: CardSchema.optional(),
    /** On Style: the frame you saw (#19 P4). */
    frame: FrameSchema.optional(),
    /** From the host, before Style: its own date, for the card (#19 P9). */
    date: CardDateSchema.optional(),
    /** On the Done screen: Go again (#19 P10). Its own marker, so a late Done from Style can't count as it. */
    again: z.literal(true).optional(),
    /** On the Done screen: Back to lobby (#25 P2). Its own marker too (never with `again`). */
    lobby: z.literal(true).optional(),
    /** Colour Match's settings screen (#55 P1): the settings you saw (a Ready for ones you no longer have doesn't count). */
    colourMatch: ColourSettingsSchema.optional(),
    /** Colour Match's Next round (#55 P5), and Dialed In's (#63 P6): the round whose reveal you saw (0 = the first). */
    // (Stacked's Next too, #68 P7.)
    round: z.union([RoundIndexSchema, DialedRoundSchema, StackedRoundSchema]).optional(),
    /** Dialed In's settings screen (#63 P1): the settings you saw. */
    dialedIn: DialedSettingsSchema.optional(),
    /** Stacked's settings screen (#68 P1): the level you saw. */
    stacked: StackedSettingsSchema.optional(),
    /**
     * Doodle (#83, #80 P21 and P24): Finish on the page; Keep drawing or Lobby on the last look. A Ready names its
     * screen, so a late one for the other screen does nothing. `ready: false` takes yours back or turns down your
     * partner's (Cancel and Not now: it's dropped on both screens).
     */
    doodle: z.enum(["finish", "keep", "lobby"]).optional(),
  }),
  /** Colour Match (#55 P1): your own settings (both see them); the match starts on them once you agree. */
  ColourSettingsSchema.extend({ type: z.literal("set-colour-settings") }),
  /**
   * Colour Match (#55 P3): lock in your guess for this round (once; the room scores it). null: no answer (time ran
   * out and the bars were never moved, #57).
   */
  z.object({
    type: z.literal("colour-lock"),
    round: RoundIndexSchema,
    guess: HsbSchema.nullable(),
  }),
  /**
   * Suit Yourself (#59 P2, P7): your pick for the current card, naming how many picks came before it in this game
   * (so it counts once). Only on your turn; the room draws the card and judges it.
   */
  z.object({
    type: z.literal("suit-pick"),
    seq: z.number().int().min(0).max(100_000),
    guess: GuessSchema,
  }),
  /** Dialed In (#63 P1): your own settings (both see them); the match starts on them once you agree. */
  DialedSettingsSchema.extend({ type: z.literal("set-dialed-settings") }),
  /**
   * Dialed In (#63 P3): lock in your guess for this round (once; the room scores it), 150-1,200 Hz. null: no
   * answer (time ran out and the dial was never moved).
   */
  z.object({
    type: z.literal("dialed-lock"),
    round: DialedRoundSchema,
    guess: PitchSchema.nullable(),
  }),
  /** Stacked (#68 P1): your own level (both see it); the game starts on it once you agree. */
  StackedSettingsSchema.extend({ type: z.literal("set-stacked-settings") }),
  /**
   * Stacked (#68 P5): lock in your count for this round (once; the room scores it), a whole number 0-99, with the time
   * your browser measured from the pile being gone to your Lock in (ms; the room checks it, see `stackedKeptMs`). At
   * 60 s your browser locks in what you have itself (ms 60,000).
   */
  z.object({
    type: z.literal("stacked-lock"),
    round: StackedRoundSchema,
    count: StackedCountSchema,
    // (Any finite number: the room checks it and rounds it to the ms, so a stopwatch's fractions are fine.)
    ms: z.number().finite(),
  }),
  /** Suit Yourself (#59 P7): carry on after the game paused (nobody there). Either of you. */
  z.object({ type: z.literal("suit-continue") }),
  /** Style (#19): choose the card's frame (either of you; both see it). */
  z.object({ type: z.literal("set-frame"), frame: FrameSchema }),
  /**
   * Pick (#18): put a photo in a slot (null: take it off), naming what you saw there, so if your partner got
   * there first, yours doesn't count.
   */
  z.object({
    type: z.literal("set-pick"),
    slot: z
      .number()
      .int()
      .min(0)
      .max(MAX_SLOTS - 1),
    photo: PhotoIndexSchema.nullable(),
    was: PhotoIndexSchema.nullable(),
  }),
  /** The Get ready settings (either person; both see it). */
  ShootSettingsSchema.extend({ type: z.literal("set-shoot") }),
  /** Stop the shoot: pressed, your camera went off, or the video connection to your partner dropped. */
  z.object({ type: z.literal("stop-shoot"), reason: z.enum(["stop", "camera-off", "connection"]) }),
  /** Back to the previous step (either person). */
  z.object({ type: z.literal("step-back") }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

/**
 * Why the server closed a connection (WebSocket close codes 4000-4999 are for applications).
 * The website uses these to show the right message.
 */
export const CLOSE_CODES = {
  roomFull: 4003,
  roomNotFound: 4004,
  sessionEnded: 4008,
  /** You joined again from another tab or device with this seat's key; this older connection was replaced. */
  replaced: 4010,
  /** No `hello` arrived in time. */
  helloTimedOut: 4015,
  /** Something other than `hello` was sent before saying hello. */
  badMessage: 4400,
  /** Nothing heard from this connection for too long; its seat was freed (reconnect to get it back). */
  noResponse: 4016,
  tooManyMessages: 4029,
  /** The room has been kept awake too long (#40 P1); the reason ends with the seconds until it opens again. */
  roomBusy: 4030,
} as const;

function parseJson<T>(schema: z.ZodType<T>, raw: unknown): T | null {
  if (typeof raw !== "string") return null;
  try {
    const result = schema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

/** Parses a raw WebSocket payload. Returns null for anything invalid. */
export function parseClientMessage(raw: unknown): ClientMessage | null {
  return parseJson(ClientMessageSchema, raw);
}

export function parseServerMessage(raw: unknown): ServerMessage | null {
  return parseJson(ServerMessageSchema, raw);
}
