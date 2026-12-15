import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanErrorMessage,
  cleanEvent,
  inAppBrowser,
  pageName,
  referrerKind,
  resetAnalytics,
  startAnalytics,
  track,
} from "./analytics";

/**
 * #52: the website's stats (tests written from docs/specs/52-analytics.md before the code). PostHog itself is a
 * pretend one: what it was set up with, and what it was asked to send.
 */
type Sent = { event: string; props: Record<string, unknown> };
let sent: Sent[];
let inits: Array<{ key: string; config: Record<string, unknown> }>;
let loads: number;

function fakePostHog() {
  return {
    init(key: string, config: Record<string, unknown>) {
      inits.push({ key, config });
    },
    capture(event: string, props: Record<string, unknown>) {
      sent.push({ event, props });
    },
  };
}
const load = async () => {
  loads++;
  return fakePostHog();
};
/** Lets the (pretend) library finish loading. */
const loaded = () => new Promise((r) => setTimeout(r, 0));

const BOOTH = "k3m9x2pq7rtz4wcd"; // 16 characters, like the room makes (P5)

beforeEach(() => {
  resetAnalytics();
  sent = [];
  inits = [];
  loads = 0;
});

describe("#52 P1: off unless set up", () => {
  it("without a key: the library is never loaded and nothing is sent", async () => {
    startAnalytics({ key: "", load });
    track("booth_created", { booth: BOOTH });
    track("page_viewed", { page: "home" });
    await loaded();
    expect(loads).toBe(0);
    expect(sent).toEqual([]);
  });

  it("before it's started (your machine, the tests): every call does nothing, and doesn't throw", async () => {
    expect(() => track("booth_created", { booth: BOOTH })).not.toThrow();
    await loaded();
    expect(sent).toEqual([]);
  });

  it("with a key: loaded once (starting twice doesn't load it twice), and events are sent", async () => {
    startAnalytics({ key: "phc_test", load });
    startAnalytics({ key: "phc_test", load });
    track("booth_created", { booth: BOOTH });
    await loaded();
    expect(loads).toBe(1);
    expect(inits).toHaveLength(1);
    expect(inits[0]!.key).toBe("phc_test");
    expect(sent.map((s) => s.event)).toEqual(["booth_created"]);
  });

  it("events from before the library finished loading are sent once it has, in order", async () => {
    startAnalytics({ key: "phc_test", load });
    track("page_viewed", { page: "home" });
    track("booth_created", { booth: BOOTH });
    expect(sent).toEqual([]);
    await loaded();
    expect(sent.map((s) => s.event)).toEqual(["page_viewed", "booth_created"]);
  });

  it("if the library can't load (a blocker), nothing breaks", async () => {
    startAnalytics({ key: "phc_test", load: () => Promise.reject(new Error("blocked")) });
    track("booth_created", { booth: BOOTH });
    await loaded();
    expect(() => track("booth_created", { booth: BOOTH })).not.toThrow();
  });
});

describe("#52 P2: cookieless, nothing kept on the device", () => {
  it("memory only; replay, click capture, surveys, flags, heatmaps and outside scripts off; US (changed: the account is in PostHog's US region, the owner, 2026-12-14)", async () => {
    startAnalytics({ key: "phc_test", load });
    await loaded();
    const c = inits[0]!.config;
    expect(c).toMatchObject({
      api_host: "https://us.i.posthog.com",
      persistence: "memory",
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      disable_surveys: true,
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      capture_exceptions: false,
      capture_performance: false,
      rageclick: false,
      save_referrer: false,
      save_campaign_params: false,
      person_profiles: "never",
      // The real site keeps PostHog's bot filter.
      opt_out_useragent_filter: false,
    });
    expect(typeof c.before_send).toBe("function");
  });

  it("nothing is written to cookies, localStorage or sessionStorage by tracking", async () => {
    const cookies = document.cookie;
    const local = localStorage.length;
    const session = sessionStorage.length;
    startAnalytics({ key: "phc_test", load });
    track("booth_created", { booth: BOOTH });
    await loaded();
    expect(document.cookie).toBe(cookies);
    expect(localStorage.length).toBe(local);
    expect(sessionStorage.length).toBe(session);
  });
});

describe("#52: the browser tests' stand-in", () => {
  it("only there: test browsers (which look like bots) aren't filtered out", async () => {
    startAnalytics({ key: "phc_test", host: "http://127.0.0.1:3199", load });
    await loaded();
    expect(inits[0]!.config).toMatchObject({
      api_host: "http://127.0.0.1:3199",
      opt_out_useragent_filter: true,
    });
  });
});

describe("#52 P3: never sent: names, codes, keys, device IDs, addresses", () => {
  beforeEach(async () => {
    startAnalytics({ key: "phc_test", load });
    await loaded();
  });

  it("properties not on the event's allow-list are dropped", async () => {
    track("booth_created", { booth: BOOTH, name: "Alex", code: "ABCDEF", seatKey: "s".repeat(40) });
    await loaded();
    expect(Object.keys(sent[0]!.props).sort()).toEqual(["booth", "lang"]);
  });

  it("values are checked too: a property that isn't one of the allowed values is dropped", async () => {
    track("page_viewed", { page: "room", ref: "summer-post", from: "social", in_app: "instagram" });
    track("page_viewed", {
      page: "/room/ABCDEF",
      ref: "Alex and Sam",
      from: "facebook.com/someone",
      in_app: "x",
    });
    track("booth_created", { booth: "ABCDEF" });
    track("partner_joined", { booth: BOOTH, wait: "12 seconds", arrived_by: "code" });
    track("hours_apart", { booth: BOOTH, hours: 15 });
    track("hours_apart", { booth: BOOTH, hours: 14 });
    await loaded();
    expect(sent[0]!.props).toMatchObject({
      page: "room",
      ref: "summer-post",
      from: "social",
      in_app: "instagram",
    });
    expect(Object.keys(sent[1]!.props)).toEqual(["lang"]);
    expect(Object.keys(sent[2]!.props)).toEqual(["lang"]);
    expect(sent[3]!.props).toEqual({ booth: BOOTH, arrived_by: "code", lang: "en" });
    expect(sent[4]!.props).toEqual({ booth: BOOTH, lang: "en" });
    expect(sent[5]!.props).toEqual({ booth: BOOTH, hours: 14, lang: "en" });
  });

  it("script_error's where: only a script file's name, page or other (mutation testing: never a code)", async () => {
    track("script_error", { name: "TypeError", where: "ABCDEF", message: "x" });
    track("script_error", { name: "TypeError", where: "app-4f2a.js", message: "x" });
    track("script_error", { name: "TypeError", where: "page", message: "x" });
    await loaded();
    expect(sent.map((s) => s.props.where)).toEqual([undefined, "app-4f2a.js", "page"]);
  });

  it("a ref tag of 20 characters is kept, 21 is dropped", async () => {
    track("page_viewed", { page: "home", ref: "a".repeat(20) });
    track("page_viewed", { page: "home", ref: "a".repeat(21) });
    await loaded();
    expect(sent[0]!.props.ref).toBe("a".repeat(20));
    expect(sent[1]!.props.ref).toBeUndefined();
  });

  it("an event that isn't on the list isn't sent at all", async () => {
    track("my_secret" as never, { booth: BOOTH });
    await loaded();
    expect(sent).toEqual([]);
  });

  it("every event carries the browser's language, just the language (en, not en-US)", async () => {
    vi.spyOn(navigator, "language", "get").mockReturnValue("pt-BR");
    track("booth_created", { booth: BOOTH });
    await loaded();
    expect(sent[0]!.props.lang).toBe("pt");
    vi.restoreAllMocks();
  });

  it("before sending: PostHog's own address properties become the page's name; person and location data go", () => {
    window.history.replaceState(null, "", "/room/ABCDEF");
    const out = cleanEvent({
      uuid: "u",
      event: "booth_created",
      properties: {
        booth: BOOTH,
        lang: "en",
        $current_url: "http://127.0.0.1:3000/room/ABCDEF",
        $pathname: "/room/ABCDEF",
        $host: "127.0.0.1:3000",
        $referrer: "https://instagram.com/alex",
        $referring_domain: "instagram.com",
        $initial_current_url: "http://127.0.0.1:3000/room/ABCDEF",
        $raw_user_agent: "Mozilla/5.0",
        $timezone: "Europe/Paris",
        $os: "Mac OS X",
        $browser: "Chrome",
        $device_type: "Desktop",
        $screen_width: 1440,
        token: "phc_test",
        distinct_id: "random",
      },
      $set: { $current_url: "http://127.0.0.1:3000/room/ABCDEF" },
      $set_once: { $initial_referrer: "https://instagram.com/alex" },
    });
    window.history.replaceState(null, "", "/");
    expect(out).not.toBeNull();
    const text = JSON.stringify(out);
    expect(text).not.toContain("ABCDEF");
    expect(text).not.toContain("instagram.com");
    expect(text).not.toContain("127.0.0.1");
    expect(text).not.toContain("Paris");
    expect(out!.properties.$current_url).toBe("/room");
    expect(out!.properties.$pathname).toBe("/room");
    expect(out!.$set).toBeUndefined();
    expect(out!.$set_once).toBeUndefined();
    // Device properties stay (P4).
    expect(out!.properties).toMatchObject({
      $os: "Mac OS X",
      $browser: "Chrome",
      $device_type: "Desktop",
      $screen_width: 1440,
      booth: BOOTH,
    });
  });

  it("before sending: an event that isn't ours (PostHog's own extras) isn't sent", () => {
    expect(cleanEvent({ uuid: "u", event: "$pageview", properties: {} })).toBeNull();
    expect(cleanEvent({ uuid: "u", event: "$autocapture", properties: {} })).toBeNull();
  });

  it("before sending: our properties are re-checked (anything added after track is dropped)", () => {
    const out = cleanEvent({
      uuid: "u",
      event: "booth_created",
      properties: { booth: BOOTH, lang: "en", name: "Alex", $os: "iOS" },
    });
    expect(out!.properties.name).toBeUndefined();
    expect(out!.properties.booth).toBe(BOOTH);
  });

  it("page names: the room page's code never appears", () => {
    expect(pageName("/")).toBe("home");
    expect(pageName("/photobooth")).toBe("photobooth");
    expect(pageName("/photobooth/")).toBe("photobooth");
    expect(pageName("/room/ABCDEF")).toBe("room");
    expect(pageName("/privacy")).toBe("privacy");
    expect(pageName("/anything-else/ABCDEF")).toBe("other");
  });

  it("where people came from: a kind, never the address", () => {
    expect(referrerKind("")).toBe("direct");
    expect(referrerKind("https://l.instagram.com/")).toBe("social");
    expect(referrerKind("https://www.tiktok.com/")).toBe("social");
    expect(referrerKind("https://www.google.com/")).toBe("search");
    expect(referrerKind("https://duckduckgo.com/")).toBe("search");
    expect(referrerKind("https://someones-blog.example/")).toBe("other");
    // From our own site: not "from" anywhere.
    expect(referrerKind(`${window.location.origin}/photobooth`)).toBe("direct");
  });

  it("in-app browsers (which often block the camera)", () => {
    expect(inAppBrowser("Mozilla/5.0 (iPhone) Instagram 300.0")).toBe("instagram");
    expect(inAppBrowser("Mozilla/5.0 (Linux; Android) [FBAN/FB4A;FBAV/400.0]")).toBe("facebook");
    expect(inAppBrowser("Mozilla/5.0 (iPhone) musical_ly_30.0 BytedanceWebview")).toBe("tiktok");
    expect(inAppBrowser("Mozilla/5.0 (iPhone) Snapchat/12.0")).toBe("other");
    expect(inAppBrowser("Mozilla/5.0 (Macintosh) Chrome/130.0 Safari/537.36")).toBe("none");
  });

  it("error messages: at most 100 characters, no numbers, no addresses, no codes", () => {
    expect(cleanErrorMessage("Cannot read properties of undefined (reading 'x')")).toBe(
      "Cannot read properties of undefined (reading 'x')",
    );
    const m = cleanErrorMessage("Failed at http://127.0.0.1:3000/room/ABCDEF line 42 for ABCDEF");
    expect(m).not.toMatch(/\d/);
    expect(m).not.toContain("ABCDEF");
    expect(m).not.toContain("http");
    // (Ordinary words: a long key-like word is blanked first, review.)
    expect(cleanErrorMessage("word ".repeat(60)).length).toBe(100);
  });
});

describe("#52 P8: capped", () => {
  it("at most 300 events per page load: the 301st isn't sent", async () => {
    startAnalytics({ key: "phc_test", load });
    for (let i = 0; i < 301; i++) track("video_dropped", { booth: BOOTH });
    await loaded();
    expect(sent).toHaveLength(300);
  });

  it("dropped events (not on the list) don't use up the cap", async () => {
    startAnalytics({ key: "phc_test", load });
    for (let i = 0; i < 50; i++) track("nope" as never, {});
    for (let i = 0; i < 300; i++) track("video_dropped", { booth: BOOTH });
    await loaded();
    expect(sent).toHaveLength(300);
  });
});
