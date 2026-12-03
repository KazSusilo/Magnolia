import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Turnstile } from "./Turnstile";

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
});
