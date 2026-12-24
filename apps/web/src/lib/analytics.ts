/**
 * #52: the website's stats (docs/specs/52-analytics.md). PostHog, cookieless: it runs in memory only, so nothing is
 * kept on the device (P2), and every event is checked against the list below before it leaves (P3, P4). Off unless
 * the build has a project key (P1): on your machine and in the unit tests every call does nothing.
 */
import { FRAMES, LAYOUTS } from "@magnolia/shared";

type Check = (v: unknown) => boolean;
const oneOf =
  (...values: string[]): Check =>
  (v) =>
    typeof v === "string" && values.includes(v);
const whole =
  (min: number, max: number): Check =>
  (v) =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const yesNo: Check = (v) => typeof v === "boolean";
const matches =
  (re: RegExp): Check =>
  (v) =>
    typeof v === "string" && re.test(v);

/** The booth's random ID (#52 P5), never the code. */
const booth = matches(/^[a-z0-9]{16}$/);
const PAGES = [
  "home",
  "photobooth",
  "colour-match",
  "suit-yourself",
  "dialed-in",
  "stacked",
  "doodle",
  "room",
  "privacy",
  "other",
] as const;
export type PageName = (typeof PAGES)[number];
const page = oneOf(...PAGES);
// (#83: Doodle's id is `draw`; its page is `doodle`.)
const activity = oneOf(
  "photobooth",
  "colour-match",
  "suit-yourself",
  "dialed-in",
  "stacked",
  "draw",
);
const BIG = 10_000_000;

/** P4: exactly these events, each with exactly these properties (and the values each may have). */
const EVENTS = {
  page_viewed: {
    page,
    ref: matches(/^[A-Za-z0-9-]{1,20}$/),
    from: oneOf("direct", "social", "search", "other"),
    in_app: oneOf("instagram", "tiktok", "facebook", "other", "none"),
  },
  booth_created: { booth },
  partner_joined: {
    booth,
    wait: oneOf("under 30 s", "under 2 min", "under 10 min", "longer"),
    arrived_by: oneOf("link", "code"),
  },
  hours_apart: { booth, hours: whole(0, 14) },
  camera_result: { result: oneOf("allowed", "refused", "none", "error") },
  video_connected: {
    booth,
    connect_s: whole(0, 3600),
    route: oneOf("direct", "through-a-router", "relay"),
  },
  video_failed: { booth },
  video_dropped: { booth },
  video_back: { booth },
  try_again_pressed: { booth },
  call_quality: { booth, best: oneOf("480", "720", "1080") },
  date_ended: { booth, minutes: whole(0, 24 * 60) },
  activity_started: { booth, activity },
  activity_finished: { booth, activity, seconds: whole(0, 24 * 3600) },
  // (Colour Match's screens for its steps: #58 P9.)
  activity_left: {
    booth,
    activity,
    // (Suit Yourself's: "game", #62; Dialed In's and Stacked's are Colour Match's four, #66, #73.)
    // (#83: Doodle's page, "draw".)
    step: oneOf(
      "layout",
      "shoot",
      "pick",
      "style",
      "done",
      "settings",
      "round",
      "reveal",
      "game",
      "draw",
    ),
  },
  played_again: { booth, activity },
  photobooth_done: {
    booth,
    layout: oneOf(...LAYOUTS.map((l) => l.id)),
    frame: oneOf(...FRAMES),
    timer: whole(0, 60),
    one_by_one: yesNo,
    retakes: whole(0, 1000),
  },
  /** #58 P9: one a match. `scores`: each round's two, whole numbers, yours first ("83-91,40-77"). */
  colour_match_done: {
    booth,
    see: (v) => v === 1 || v === 3 || v === 5,
    answer: (v) => v === 0 || v === 10 || v === 20 || v === 30,
    best_of: (v) => v === 3 || v === 5 || v === 7,
    rounds: whole(1, 7),
    draw: yesNo,
    no_answers: whole(0, 7),
    scores: matches(/^(\d{1,3}-\d{1,3},){0,6}\d{1,3}-\d{1,3}$/),
  },
  /**
   * #66 (#63 P20): one a match, from the host: the settings, how many rounds, a draw, no answers, and each round's two
   * scores as whole numbers (0-100, the host's first), to tune the scoring and the lines. No notes or guesses.
   */
  dialed_in_done: {
    booth,
    hear: (v) => v === 1 || v === 3 || v === 5,
    answer: (v) => v === 0 || v === 10 || v === 20 || v === 30,
    first_to: (v) => v === 3 || v === 5,
    rounds: whole(1, 9),
    draw: yesNo,
    no_answers: whole(0, 9),
    scores: matches(/^((100|\d{1,2})-(100|\d{1,2}),){0,8}(100|\d{1,2})-(100|\d{1,2})$/),
  },
  /**
   * #73 (#68 P18): one a game, from the host, to tune the levels: the level; how many rounds each of you got exactly
   * ("7-4"); each round's two misses in whole cubes, no sign ("0-1,2-0"); each round's two times to one decimal (0-60 s,
   * "2.4-2.8"); a draw; how many rounds the 60 s locked someone in; #74: how many rounds took a bank pile. The host's
   * first. No counts, piles, names or codes.
   */
  stacked_done: {
    booth,
    level: oneOf("easy", "normal", "hard"),
    perfects: matches(/^(10|\d)-(10|\d)$/),
    // (Exactly the 10 rounds of a whole game; no leading zeros.)
    off: matches(/^(([1-9]?\d)-([1-9]?\d),){9}([1-9]?\d)-([1-9]?\d)$/),
    seconds: matches(
      /^((60\.0|[1-5]?\d\.\d)-(60\.0|[1-5]?\d\.\d),){9}(60\.0|[1-5]?\d\.\d)-(60\.0|[1-5]?\d\.\d)$/,
    ),
    draw: yesNo,
    auto_locked: whole(0, 10),
    /** #74 P7: how many of the 10 rounds took a bank pile. */
    banked: whole(0, 10),
  },
  /** #62 P20: one a game: how long (turns), how often time ran out, and win or draw. Nothing else (the owner). */
  suit_yourself_done: {
    booth,
    turns: whole(1, 10_000),
    timeouts: whole(0, 10_000),
    result: oneOf("win", "draw"),
  },
  /**
   * #83 (#80 P28, D14): one per last look, from the host: how long, the finished drawing actions and pictures (the
   * host's first), the paper at the end and the clears. Never colours, points, pictures, names or codes.
   */
  doodle_done: {
    booth,
    minutes: whole(0, 480),
    actions: matches(/^(0|[1-9]\d{0,3})-(0|[1-9]\d{0,3})$/),
    pictures: matches(/^(0|[1-9]\d{0,3})-(0|[1-9]\d{0,3})$/),
    paper: oneOf("white", "white-grid", "white-lined", "night", "night-grid", "night-lined"),
    clears: whole(0, 100),
  },
  // (#83: Doodle's Save, "picture".)
  keepsake_saved: { booth, activity, format: oneOf("strip", "card", "picture") },
  keepsake_failed: { booth, activity, reason: oneOf("drawing", "saving") },
  date_feedback: { booth, thumb: oneOf("up", "down") },
  problem_shown: { problem: matches(/^[a-z0-9-]{1,40}$/) },
  script_error: {
    name: matches(/^[A-Za-z]{1,40}$/),
    // A script file of ours, or "page" (an inline script: its "file" is the page's address) or "other".
    where: (v) => v === "page" || v === "other" || matches(/^[A-Za-z0-9._-]{1,60}\.js$/)(v),
    message: (v) => typeof v === "string" && v.length <= 100 && !/\d/.test(v),
  },
  page_speed: {
    page,
    load_ms: whole(0, BIG),
    respond_ms: whole(0, BIG),
    shift: (v) => typeof v === "number" && v >= 0 && v <= 100,
  },
} satisfies Record<string, Record<string, Check>>;

export type EventName = keyof typeof EVENTS;
export type EventProps = Record<string, string | number | boolean | null | undefined>;

/** P8: at most this many events per page load (a bug in a loop can't use up the month). */
const MAX_EVENTS_PER_LOAD = 300;
/** PostHog's US address: the project is in PostHog's US region (the owner, 2026-12-14). */
export const POSTHOG_HOST = "https://us.i.posthog.com";

/** The parts of PostHog we use. */
interface PostHogLike {
  init(key: string, config: Record<string, unknown>): unknown;
  capture(
    event: string,
    props: Record<string, unknown>,
    options?: Record<string, unknown>,
  ): unknown;
}

let client: PostHogLike | null = null;
let starting = false;
let queue: Array<[string, Record<string, unknown>, Record<string, unknown> | undefined]> = [];
let count = 0;
/** The booth you're in (#52 P5), from the room's welcome: events about the date carry it. */
let currentBooth: string | null = null;

/** The booth you're in now (null: none). Events with a `booth` property get it unless they say otherwise. */
export function setBooth(id: string | null | undefined): void {
  currentBooth = id && /^[a-z0-9]{16}$/.test(id) ? id : null;
}
export function getBooth(): string | null {
  return currentBooth;
}

/** The browser's language, just the language ("en", not "en-US"). */
function language(): string {
  const l = (typeof navigator !== "undefined" ? navigator.language : "").split("-")[0] ?? "";
  return /^[a-z]{2,3}$/i.test(l) ? l.toLowerCase() : "other";
}

/** Keeps only the event's allowed properties with allowed values (P3). */
function allowed(event: string, props: Record<string, unknown>): Record<string, unknown> | null {
  const rules = (EVENTS as Record<string, Record<string, Check>>)[event];
  if (!rules) return null;
  const out: Record<string, unknown> = {};
  for (const [k, ok] of Object.entries(rules)) if (ok(props[k])) out[k] = props[k];
  return out;
}

/** Sends one event (P4), if it's on the list; its properties are checked against the list (P3). */
export function track(
  event: EventName,
  props: EventProps = {},
  opts?: { leaving?: boolean },
): void {
  try {
    if (!client && !starting) return;
    const rules = (EVENTS as Record<string, Record<string, Check>>)[event];
    const withBooth =
      rules && "booth" in rules && props.booth === undefined
        ? { ...props, booth: currentBooth }
        : props;
    const clean = allowed(event, withBooth);
    if (!clean) return;
    if (count >= MAX_EVENTS_PER_LOAD) return;
    count++;
    clean.lang = language();
    // (Leaving the page: sent with the browser's "send this even as the page closes".)
    const options = opts?.leaving ? { transport: "sendBeacon" } : undefined;
    if (client) client.capture(event, clean, options);
    else queue.push([event, clean, options]);
  } catch {
    // Stats never break the app.
  }
}

/** The page's name, for PostHog's address properties (the room page's address holds the code: P3). */
export function pageName(pathname: string): PageName {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/") return "home";
  if (p === "/photobooth") return "photobooth";
  if (p === "/colour-match") return "colour-match";
  if (p === "/suit-yourself") return "suit-yourself";
  if (p === "/dialed-in") return "dialed-in";
  if (p === "/stacked") return "stacked";
  if (p === "/doodle") return "doodle";
  if (p === "/privacy") return "privacy";
  if (p.startsWith("/room/") || p === "/room") return "room";
  return "other";
}

/** Where someone came from, as a kind (never the address). */
export function referrerKind(referrer: string): "direct" | "social" | "search" | "other" {
  if (!referrer) return "direct";
  let host: string;
  try {
    const url = new URL(referrer);
    if (typeof window !== "undefined" && url.origin === window.location.origin) return "direct";
    host = url.hostname.toLowerCase();
  } catch {
    return "other";
  }
  const is = (...names: string[]) =>
    names.some((n) => host === n || host.endsWith(`.${n}`) || host.includes(`.${n}.`));
  if (
    is(
      "instagram.com",
      "facebook.com",
      "fb.com",
      "messenger.com",
      "tiktok.com",
      "twitter.com",
      "x.com",
      "t.co",
      "reddit.com",
      "threads.net",
      "snapchat.com",
      "pinterest.com",
      "whatsapp.com",
      "discord.com",
      "youtube.com",
      "linkedin.com",
    )
  )
    return "social";
  if (/(^|\.)(google|bing|duckduckgo|yahoo|baidu|yandex|ecosia|brave)\./.test(`.${host}`))
    return "search";
  return "other";
}

/** In-app browsers (Instagram's, TikTok's…): they often block the camera. */
export function inAppBrowser(ua: string): "instagram" | "tiktok" | "facebook" | "other" | "none" {
  if (/Instagram/i.test(ua)) return "instagram";
  if (/FBAN|FBAV|FB_IAB|FBIOS|FB4A/.test(ua)) return "facebook";
  if (/musical_ly|BytedanceWebview|TikTok|trill_/i.test(ua)) return "tiktok";
  if (/Snapchat|Line\/|KAKAOTALK|Twitter|LinkedInApp|Pinterest|WhatsApp|; wv\)/i.test(ua))
    return "other";
  return "none";
}

/** An error's message, safe to send: no addresses, numbers or code-like words, at most 100 characters (P3). */
export function cleanErrorMessage(message: string): string {
  return message
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "…")
    .replace(/\S*\/\S*/g, "…")
    .replace(/[A-Za-z0-9_-]{16,}/g, "…")
    .replace(/\d+/g, "")
    .replace(/\b[A-Z0-9]{4,}\b/g, "…")
    .slice(0, 100);
}

/** PostHog's own properties that may stay (device, library, ids that are new every page load). */
const POSTHOG_KEEP = new Set([
  "$os",
  "$os_version",
  "$browser",
  "$browser_version",
  "$device_type",
  "$screen_height",
  "$screen_width",
  "$viewport_height",
  "$viewport_width",
  "$lib",
  "$lib_version",
  "$insert_id",
  "$time",
  "$device_id",
  "$session_id",
  "$window_id",
  "$process_person_profile",
  "$is_identified",
  "distinct_id",
  "token",
]);

/**
 * The last check before an event leaves (PostHog's `before_send`): only our events; our properties re-checked;
 * PostHog's address properties replaced by the page's name; anything about the person or place dropped (P3).
 */
export function cleanEvent<
  T extends {
    event: string;
    properties: Record<string, unknown>;
    $set?: unknown;
    $set_once?: unknown;
    $unset?: unknown;
  },
>(cr: T): T | null {
  const ours = allowed(cr.event, cr.properties ?? {});
  if (!ours) return null;
  const props: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(cr.properties ?? {})) if (POSTHOG_KEEP.has(k)) props[k] = v;
  const where = `/${pageName(typeof window !== "undefined" ? window.location.pathname : "/")}`;
  props.$current_url = where;
  props.$pathname = where;
  props.$process_person_profile = false;
  // (Besides the project's own "location lookup off": review.)
  props.$geoip_disable = true;
  const out = { ...cr, properties: { ...props, ...ours } };
  const lang = cr.properties?.lang;
  if (typeof lang === "string" && /^([a-z]{2,3}|other)$/.test(lang)) out.properties.lang = lang;
  delete out.$set;
  delete out.$set_once;
  delete out.$unset;
  return out;
}

/** Only the browser tests may send the stats elsewhere: to their local stand-in, on this computer. */
export function statsHost(configured: string | undefined): string {
  return configured && /^http:\/\/127\.0\.0\.1:\d+$/.test(configured) ? configured : POSTHOG_HOST;
}

/**
 * Starts the stats (once). `load`: how to load PostHog (the bundled library, which never loads anything from
 * PostHog's servers: P2).
 */
export function startAnalytics(opts: {
  key: string;
  host?: string;
  load?: () => Promise<PostHogLike>;
  /** Waited for before loading the library (the page's load: it never slows the page); events queue meanwhile. */
  when?: Promise<unknown>;
}): void {
  if (!opts.key || client || starting) return;
  starting = true;
  const load =
    opts.load ??
    (async () =>
      (await import("posthog-js/dist/module.slim.no-external")).default as unknown as PostHogLike);
  Promise.resolve(opts.when)
    .then(() => load())
    .then((ph) => {
      ph.init(opts.key, {
        api_host: opts.host ?? POSTHOG_HOST,
        // P2: memory only: no cookies, no local or session storage; a new anonymous visitor each page load.
        persistence: "memory",
        person_profiles: "never",
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_product_tours: true,
        disable_conversations: true,
        disable_web_experiments: true,
        advanced_disable_flags: true,
        disable_external_dependency_loading: true,
        capture_heatmaps: false,
        capture_dead_clicks: false,
        capture_exceptions: false,
        capture_performance: false,
        rageclick: false,
        save_referrer: false,
        save_campaign_params: false,
        disable_scroll_properties: true,
        before_send: cleanEvent,
        // PostHog drops events from browsers that look like bots: kept on, except for the browser tests' own
        // stand-in (their test browsers look like bots).
        opt_out_useragent_filter: (opts.host ?? POSTHOG_HOST) !== POSTHOG_HOST,
      });
      client = ph;
      for (const [e, p, o] of queue.splice(0)) ph.capture(e, p, o);
    })
    .catch(() => {
      queue = [];
    })
    .finally(() => {
      starting = false;
    });
}

/** Tests only: back to "not started". */
export function resetAnalytics(): void {
  client = null;
  starting = false;
  queue = [];
  count = 0;
  currentBooth = null;
}
