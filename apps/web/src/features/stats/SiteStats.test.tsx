import { act, render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetAnalytics } from "@/lib/analytics";

/** #51 P4: page_viewed, page_speed and script_error, from the site's layout (tests first). */
let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

import { SiteStats } from "./SiteStats";

let sent: Array<{ event: string; props: Record<string, unknown> }>;
const load = async () => ({
  init: () => {},
  capture: (event: string, props: Record<string, unknown>) => void sent.push({ event, props }),
});
const flush = () => act(async () => {});
const events = (name: string) => sent.filter((s) => s.event === name).map((s) => s.props);

beforeEach(() => {
  resetAnalytics();
  sent = [];
  pathname = "/";
  window.history.replaceState(null, "", "/");
});

describe("#51 P1: started by the site, only with a key", () => {
  it("no key: nothing", async () => {
    render(<SiteStats statsKey="" load={load} />);
    await flush();
    expect(sent).toEqual([]);
  });
});

describe("#51: the library waits for the page to load (it never slows the page)", () => {
  it("not loaded while the page is still loading; the first page_viewed is sent once it has", async () => {
    let loads = 0;
    const counted = async () => (loads++, load());
    Object.defineProperty(document, "readyState", { value: "loading", configurable: true });
    render(<SiteStats statsKey="phc_test" load={counted} />);
    await flush();
    expect(loads).toBe(0);
    Object.defineProperty(document, "readyState", { value: "complete", configurable: true });
    window.dispatchEvent(new Event("load"));
    await flush();
    expect(loads).toBe(1);
    expect(events("page_viewed")).toHaveLength(1);
  });
});

describe("#51 P4: page_viewed", () => {
  it("the page's name, the ref tag, where from and the in-app browser; never the address", async () => {
    window.history.replaceState(null, "", "/?ref=summer-post&code=ABCDEF");
    render(<SiteStats statsKey="phc_test" load={load} referrer="https://l.instagram.com/" />);
    await flush();
    expect(events("page_viewed")).toEqual([
      { page: "home", ref: "summer-post", from: "social", in_app: "none", lang: "en" },
    ]);
  });

  it("moving to another page in the site: another page_viewed (from: direct); the room's code never sent", async () => {
    const { rerender } = render(<SiteStats statsKey="phc_test" load={load} />);
    pathname = "/room/ABCDEF";
    window.history.replaceState(null, "", "/room/ABCDEF");
    rerender(<SiteStats statsKey="phc_test" load={load} />);
    await flush();
    expect(events("page_viewed").map((p) => p.page)).toEqual(["home", "room"]);
    expect(JSON.stringify(sent)).not.toContain("ABCDEF");
  });
});

describe("#51 P4: script_error", () => {
  it("an error on the page: its kind, the file's name and a cleaned message", async () => {
    render(<SiteStats statsKey="phc_test" load={load} />);
    await flush();
    const error = new TypeError("Cannot read properties of null (reading 'ABCDEF') at 12");
    window.dispatchEvent(
      new ErrorEvent("error", {
        error,
        message: error.message,
        filename: `${window.location.origin}/_next/static/chunks/app-4f2a.js?v=1`,
      }),
    );
    await flush();
    const [e] = events("script_error");
    expect(e).toMatchObject({ name: "TypeError", where: "app-4f2a.js" });
    expect(String(e!.message)).not.toMatch(/\d|ABCDEF/);
  });

  it("review (high): an inline script's error on the room page (its 'file' is the page) says page, never the code", async () => {
    window.history.replaceState(null, "", "/room/ABCDEF");
    render(<SiteStats statsKey="phc_test" load={load} />);
    await flush();
    const at = (filename: string) =>
      window.dispatchEvent(new ErrorEvent("error", { message: "x", filename }));
    at(`${window.location.origin}/room/ABCDEF`);
    at("https://extension.example/inject/ABCDEF");
    at("blob:http://127.0.0.1:3000/4f2a9c1e-0000-4000-8000-000000000000");
    at(`${window.location.origin}/_next/static/chunks/app-4f2a.js`);
    await flush();
    expect(events("script_error").map((e) => e.where)).toEqual([
      "page",
      "other",
      "other",
      "app-4f2a.js",
    ]);
    expect(JSON.stringify(sent)).not.toContain("ABCDEF");
  });

  it("at most 10 a page load (an error in a loop)", async () => {
    render(<SiteStats statsKey="phc_test" load={load} />);
    await flush();
    for (let i = 0; i < 25; i++) window.dispatchEvent(new ErrorEvent("error", { message: "x" }));
    await flush();
    expect(events("script_error")).toHaveLength(10);
  });

  it("a promise that failed with nobody catching it counts too", async () => {
    render(<SiteStats statsKey="phc_test" load={load} />);
    await flush();
    const ev = new Event("unhandledrejection") as Event & { reason?: unknown };
    ev.reason = new RangeError("too far");
    window.dispatchEvent(ev);
    await flush();
    expect(events("script_error")[0]).toMatchObject({ name: "RangeError", message: "too far" });
  });
});

describe("#51 P4: page_speed (once a page load)", () => {
  it("how long the page took to answer and to load, and how much it jumped about", async () => {
    vi.spyOn(performance, "getEntriesByType").mockImplementation(((type: string) =>
      type === "navigation"
        ? [{ responseStart: 120.4, loadEventEnd: 900.6, startTime: 0 }]
        : []) as unknown as typeof performance.getEntriesByType);
    render(<SiteStats statsKey="phc_test" load={load} speedAfterMs={0} />);
    await flush();
    await act(() => new Promise((r) => setTimeout(r, 5)));
    expect(events("page_speed")).toEqual([
      { page: "home", load_ms: 901, respond_ms: 120, shift: 0, lang: "en" },
    ]);
    vi.restoreAllMocks();
  });
});
