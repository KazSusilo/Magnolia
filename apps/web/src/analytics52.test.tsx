import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import PhotoboothPage from "@/app/photobooth/page";
import PrivacyPage from "@/app/privacy/page";
import { DateFeedback, resetDateFeedback } from "@/features/photobooth/DateFeedback";
import { resetAnalytics, startAnalytics } from "@/lib/analytics";
import { checkBuildEnv } from "@/lib/buildChecks";
import { securityHeaders } from "@/lib/securityHeaders";

/** #52: the privacy page, its link, "How was your date?", and the site letting the stats through (tests first). */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/photobooth",
}));
vi.mock("@/features/rooms/Turnstile", () => ({ Turnstile: () => null }));

let sent: Array<{ event: string; props: Record<string, unknown> }>;
beforeEach(() => {
  resetAnalytics();
  resetDateFeedback();
  sent = [];
});
async function withStats() {
  startAnalytics({
    key: "phc_test",
    load: async () => ({
      init: () => {},
      capture: (event: string, props: Record<string, unknown>) => void sent.push({ event, props }),
    }),
  });
  await act(async () => {});
}

describe("#52 P7: the privacy page", () => {
  it("is exactly the owner's four lines, under a Privacy heading", () => {
    render(<PrivacyPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Privacy" })).toBeInTheDocument();
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items.map((i) => i.textContent?.replace(/\s+/g, " ").trim())).toEqual([
      "Your video, sound and photos go straight between you and your partner. They never touch our servers.",
      "We track how Magnolia gets used, such as rooms created, connection issues and activities played, to make a better experience for everyone.",
      "We never collect your name, your room's code, your photos or anything you say.",
      "Nothing is stored on your device to track you.",
    ]);
  });

  it("no contact details: no email, no GitHub, no outside links (only back home)", () => {
    const { container } = render(<PrivacyPage />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/@|github|mailto/i);
    const links = screen.queryAllByRole("link").map((l) => l.getAttribute("href"));
    expect(links.every((h) => h === "/")).toBe(true);
  });

  it("linked from the home page's footer, under the version", () => {
    const { container } = render(<HomePage />);
    const link = screen.getByRole("link", { name: "Privacy" });
    expect(link.getAttribute("href")).toBe("/privacy");
    const corner = screen.getByText(/^v\d+\.\d+\.\d+/);
    // In the version's corner, after the version (#48's test keeps the version's own element in the corner).
    expect(corner.contains(link)).toBe(true);
    expect(corner.textContent).toMatch(/^v\d+\.\d+\.\d+.*Privacy$/);
    expect(container.querySelectorAll('a[href="/privacy"]')).toHaveLength(1);
  });

  it("only the home page links to it (not the photobooth's page)", () => {
    render(<PhotoboothPage />);
    expect(screen.queryByRole("link", { name: "Privacy" })).toBeNull();
  });
});

describe("#52 P6: How was your date?", () => {
  it("asks, with a thumbs up and a thumbs down", () => {
    render(<DateFeedback booth="k3m9x2pq7rtz4wcd" />);
    expect(screen.getByText("How was your date?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "It was good" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "It wasn't great" })).toBeInTheDocument();
  });

  it("one tap: Thanks, the buttons go, and date_feedback is sent once with the thumb", async () => {
    await withStats();
    render(<DateFeedback booth="k3m9x2pq7rtz4wcd" />);
    fireEvent.click(screen.getByRole("button", { name: "It wasn't great" }));
    await act(async () => {});
    expect(screen.getByRole("status")).toHaveTextContent("Thanks! 💛");
    expect(screen.queryByRole("button", { name: "It was good" })).toBeNull();
    expect(sent.filter((s) => s.event === "date_feedback")).toEqual([
      { event: "date_feedback", props: { booth: "k3m9x2pq7rtz4wcd", thumb: "down", lang: "en" } },
    ]);
  });

  it("once per date per person: shown again for the same booth (another round), it stays answered", async () => {
    await withStats();
    const { unmount } = render(<DateFeedback booth="k3m9x2pq7rtz4wcd" />);
    fireEvent.click(screen.getByRole("button", { name: "It was good" }));
    unmount();
    render(<DateFeedback booth="k3m9x2pq7rtz4wcd" />);
    expect(screen.queryByRole("button", { name: "It was good" })).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Thanks! 💛");
    await act(async () => {});
    expect(sent.filter((s) => s.event === "date_feedback")).toHaveLength(1);
  });

  it("a different date (another booth) asks again", () => {
    render(<DateFeedback booth="k3m9x2pq7rtz4wcd" />);
    fireEvent.click(screen.getByRole("button", { name: "It was good" }));
    render(<DateFeedback booth="aaaaaaaaaaaaaaaa" />);
    expect(screen.getAllByRole("button", { name: "It was good" })).toHaveLength(1);
  });

  it("skipping it changes nothing (no event)", async () => {
    await withStats();
    render(<DateFeedback booth="k3m9x2pq7rtz4wcd" />);
    await act(async () => {});
    expect(sent).toEqual([]);
  });
});

describe("#52 P1, P3: the site lets the stats through, and only to PostHog's US address (changed: the account is in PostHog's US region, the owner, 2026-12-14)", () => {
  const parse = (file: string) =>
    Object.fromEntries(
      file
        .split("\n")
        .find((l) => l.includes("Content-Security-Policy"))!
        .replace(/^\s*Content-Security-Policy:\s*/, "")
        .split(";")
        .map((d) => d.trim().split(/\s+/))
        .map(([k, ...v]) => [k, v]),
    ) as Record<string, string[]>;

  it("connect-src: our server, its socket, PostHog's US address; nothing else", () => {
    const csp = parse(
      securityHeaders({
        realtimeUrl: "https://magnolia-realtime.example.workers.dev",
        turnstileScriptUrl: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
      }),
    );
    expect(csp["connect-src"]!.sort()).toEqual(
      [
        "'self'",
        "https://magnolia-realtime.example.workers.dev",
        "wss://magnolia-realtime.example.workers.dev",
        "https://us.i.posthog.com",
      ].sort(),
    );
    // No PostHog scripts: the library is bundled (P2).
    expect(csp["script-src"]).not.toContain("https://us.i.posthog.com");
  });

  it("the browser tests' local stand-in for PostHog is allowed when the test build uses it", () => {
    const csp = parse(
      securityHeaders({
        realtimeUrl: "http://127.0.0.1:8788",
        turnstileScriptUrl: "http://127.0.0.1:3199/turnstile.js",
        statsHost: "http://127.0.0.1:3199",
      }),
    );
    expect(csp["connect-src"]).toContain("http://127.0.0.1:3199");
  });

  it("a real deploy refuses a stats address other than PostHog's US one (it's for the tests only)", () => {
    const real = {
      NEXT_PUBLIC_REALTIME_URL: "https://magnolia-realtime.example.workers.dev",
      NEXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAAAAAAreal",
    };
    expect(() => checkBuildEnv(real, true)).not.toThrow();
    expect(() =>
      checkBuildEnv({ ...real, NEXT_PUBLIC_POSTHOG_HOST: "https://us.i.posthog.com" }, true),
    ).not.toThrow();
    expect(() =>
      checkBuildEnv({ ...real, NEXT_PUBLIC_POSTHOG_HOST: "https://evil.example" }, true),
    ).toThrow(/NEXT_PUBLIC_POSTHOG_HOST/);
    expect(() =>
      checkBuildEnv({ ...real, NEXT_PUBLIC_POSTHOG_HOST: "http://127.0.0.1:3199" }, true),
    ).toThrow(/NEXT_PUBLIC_POSTHOG_HOST/);
  });
});
