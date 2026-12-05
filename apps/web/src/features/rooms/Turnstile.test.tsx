import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetTurnstileLoad, Turnstile } from "./Turnstile";

type Options = {
  sitekey: string;
  action: string;
  callback: (t: string) => void;
  "expired-callback": () => void;
};

let rendered: Options[];
const api = {
  render: vi.fn((_el: HTMLElement, options: Options) => {
    rendered.push(options);
    return `w${rendered.length}`;
  }),
  reset: vi.fn(),
  remove: vi.fn(),
};

beforeEach(() => {
  rendered = [];
  window.turnstile = api as unknown as NonNullable<Window["turnstile"]>;
});
afterEach(() => {
  delete window.turnstile;
  vi.clearAllMocks();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("Turnstile", () => {
  it("renders the widget with our site key and action, and passes tokens on", async () => {
    const onToken = vi.fn();
    render(<Turnstile action="create" onToken={onToken} />);
    await flush();
    expect(rendered[0]).toMatchObject({ sitekey: "1x00000000000000000000AA", action: "create" });
    rendered[0]!.callback("tok");
    expect(onToken).toHaveBeenLastCalledWith("tok");
    rendered[0]!["expired-callback"]();
    expect(onToken).toHaveBeenLastCalledWith(null);
  });

  it("asks for a fresh token when told to (tokens are single-use)", async () => {
    const onToken = vi.fn();
    const { rerender } = render(<Turnstile action="create" onToken={onToken} resetSignal={0} />);
    await flush();
    rerender(<Turnstile action="create" onToken={onToken} resetSignal={1} />);
    expect(api.reset).toHaveBeenCalledWith("w1");
    expect(onToken).toHaveBeenLastCalledWith(null);
  });

  it("removes the widget when it goes away", async () => {
    const { unmount } = render(<Turnstile action="join" onToken={() => {}} />);
    await flush();
    unmount();
    expect(api.remove).toHaveBeenCalledWith("w1");
  });

  it("if Cloudflare's script is blocked (e.g. an ad blocker), says so and offers to try again", async () => {
    delete window.turnstile;
    for (const s of document.head.querySelectorAll("script")) s.remove();
    const onToken = vi.fn();
    render(<Turnstile action="create" onToken={onToken} />);
    const script = document.head.querySelector('script[src*="challenges.cloudflare.com"]')!;
    await act(async () => {
      script.dispatchEvent(new Event("error"));
    });
    expect(screen.getByRole("alert")).toHaveTextContent(
      /couldn't load.*challenges\.cloudflare\.com/,
    );
    expect(onToken).toHaveBeenLastCalledWith(null);

    window.turnstile = api as unknown as NonNullable<Window["turnstile"]>;
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try the check again" }));
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(api.render).toHaveBeenCalledOnce();
  });

  it("if the check itself errors, says so", async () => {
    render(<Turnstile action="create" onToken={() => {}} />);
    await flush();
    await act(async () => {
      (rendered[0] as unknown as { "error-callback": () => void })["error-callback"]();
    });
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("loads Cloudflare's script once if it isn't there yet", async () => {
    delete window.turnstile;
    render(<Turnstile action="join" onToken={() => {}} />);
    render(<Turnstile action="join" onToken={() => {}} />);
    const scripts = document.head.querySelectorAll('script[src*="challenges.cloudflare.com"]');
    expect(scripts).toHaveLength(1);
    window.turnstile = api as unknown as NonNullable<Window["turnstile"]>;
    scripts[0]!.dispatchEvent(new Event("load"));
    await flush();
    expect(api.render).toHaveBeenCalledTimes(2);
  });

  describe("#16 P2: a script that never arrives doesn't leave you stuck", () => {
    beforeEach(() => {
      vi.useFakeTimers();
      delete window.turnstile;
      forgetTurnstileLoad(); // (a load left stuck by an earlier test)
      for (const el of document.head.querySelectorAll("script")) el.remove();
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const scripts = () =>
      document.head.querySelectorAll('script[src*="challenges.cloudflare.com"]');

    it("still waiting at 14.9 s; at 15 s it says it couldn't load (mentioning your connection) and offers Try again", async () => {
      const onToken = vi.fn();
      render(<Turnstile action="create" onToken={onToken} />);
      await act(async () => vi.advanceTimersByTime(14_900));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await act(async () => vi.advanceTimersByTime(100));
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The human check couldn't load. Check your connection, and if you use an ad or tracker blocker, allow challenges.cloudflare.com. Then try again.",
      );
      expect(screen.getByRole("button", { name: "Try the check again" })).toBeInTheDocument();
      expect(onToken).toHaveBeenLastCalledWith(null);
    });

    it("Try again starts a fresh load (a new script, the stuck one removed) and a fresh 15 s", async () => {
      render(<Turnstile action="create" onToken={() => {}} />);
      await act(async () => vi.advanceTimersByTime(15_000));
      const stuck = scripts()[0];
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Try the check again" }));
      });
      expect(scripts()).toHaveLength(1);
      expect(scripts()[0]).not.toBe(stuck);
      // A fresh copy: the browser can't reuse the stuck request for it.
      expect((scripts()[0] as HTMLScriptElement).src).not.toBe((stuck as HTMLScriptElement).src);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await act(async () => vi.advanceTimersByTime(14_900));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument(); // a fresh 15 s
      await act(async () => vi.advanceTimersByTime(100));
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    it("a late error from the given-up script doesn't disturb the retry (no message, no extra script)", async () => {
      render(<Turnstile action="create" onToken={() => {}} />);
      await act(async () => vi.advanceTimersByTime(15_000));
      const stuck = scripts()[0]!;
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Try the check again" }));
      });
      await act(async () => {
        stuck.dispatchEvent(new Event("error")); // the old one finally fails
      });
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(document.head.querySelectorAll("script[data-turnstile-loader]")).toHaveLength(1);
      // …and the retry still works when its script arrives.
      window.turnstile = api as unknown as NonNullable<Window["turnstile"]>;
      await act(async () => {
        document.head
          .querySelector("script[data-turnstile-loader]")!
          .dispatchEvent(new Event("load"));
      });
      expect(api.render).toHaveBeenCalledOnce();
    });

    it("a script that arrives late is used, and the message goes away", async () => {
      const onToken = vi.fn();
      render(<Turnstile action="create" onToken={onToken} />);
      await act(async () => vi.advanceTimersByTime(15_000));
      expect(screen.getByRole("alert")).toBeInTheDocument();
      window.turnstile = api as unknown as NonNullable<Window["turnstile"]>;
      await act(async () => {
        scripts()[0]!.dispatchEvent(new Event("load"));
      });
      expect(api.render).toHaveBeenCalledOnce();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      await act(async () => rendered[0]!.callback("late-token"));
      expect(onToken).toHaveBeenLastCalledWith("late-token");
    });

    it("a script that loads in time: no message, ever", async () => {
      render(<Turnstile action="create" onToken={() => {}} />);
      window.turnstile = api as unknown as NonNullable<Window["turnstile"]>;
      await act(async () => {
        scripts()[0]!.dispatchEvent(new Event("load"));
      });
      await act(async () => vi.advanceTimersByTime(60_000));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });
  });
});

describe("#16 P1: where the bot-check script comes from", () => {
  it("by default (and on the real site) it's Cloudflare's own address", async () => {
    const { config } = await import("@/lib/config");
    expect(config.turnstileScriptUrl).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    );
  });
});

describe("#16 P1: the real site can't be pointed elsewhere", () => {
  it("with the real (default) address, the test-only switch changes nothing", () => {
    delete window.turnstile;
    forgetTurnstileLoad();
    window.__MAGNOLIA_REAL_TURNSTILE__ = true;
    render(<Turnstile action="create" onToken={() => {}} />);
    const script = document.head.querySelector<HTMLScriptElement>("script[data-turnstile-loader]")!;
    expect(new URL(script.src).origin).toBe("https://challenges.cloudflare.com");
    delete window.__MAGNOLIA_REAL_TURNSTILE__;
  });
});
