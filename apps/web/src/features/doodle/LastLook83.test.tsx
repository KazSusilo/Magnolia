import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LastLook, type LastLookProps } from "./LastLook";

/**
 * #83 (#80 P24, D12): the last look, as the mockup's Cards.tsx (exp/doodle-mockups 0beead6). Tests written from the
 * spec before the code: "Your Doodle", Save, Keep drawing (yellow), Lobby (lilac); a pressed one "Not yet" (lilac) and
 * "Waiting for your partner…"; your partner's pick with Not now and Agree; the clash; on a phone no title, Keep drawing
 * and Lobby side by side; the status in your partner's colour's ink; "How was your date?".
 */
const INK = "#a3245f";
function show(over: Partial<LastLookProps> = {}) {
  const props: LastLookProps = {
    src: "blob:picture",
    phone: false,
    w: 1000,
    h: 640,
    onSave: vi.fn(),
    ask: { me: null, partner: null },
    clash: false,
    onChoose: vi.fn(),
    onNotNow: vi.fn(),
    partner: "",
    ink: INK,
    ...over,
  };
  const r = render(<LastLook {...props} />);
  return { ...r, props };
}
const btn = (name: string | RegExp) => screen.getByRole("button", { name });
const yellow = (el: HTMLElement) => el.className.includes("bg-primary");
const lilac = (el: HTMLElement) => el.className.includes("bg-secondary");

describe("#80 P24: the last look on a computer", () => {
  it("the picture big on the left; a 224 px column: Your Doodle, Save, Keep drawing (yellow), Lobby (lilac), How was your date?", () => {
    const { container } = show();
    const img = screen.getByRole("img", { name: "What you drew together" });
    expect(img.getAttribute("src")).toBe("blob:picture");
    const col = container.querySelector<HTMLElement>("[data-last-column]")!;
    expect(col.style.width).toBe("224px");
    const c = within(col);
    expect(c.getByRole("heading", { name: "Your Doodle" })).toBeTruthy();
    const names = c.getAllByRole("button").map((b) => b.textContent?.trim());
    expect(names.slice(0, 3)).toEqual(["Save", "Keep drawing", "Lobby"]);
    expect(yellow(btn("Keep drawing"))).toBe(true);
    expect(lilac(btn("Lobby"))).toBe(true);
    expect(c.getByText("How was your date?")).toBeTruthy();
    // The picture: as big as the column leaves, 4:3 (the mockup's sizes).
    expect(img.style.width).toBe(`${Math.min(1000 - 224 - 20, (640 * 4) / 3)}px`);
    expect(img.style.height).toBe(`${(Math.min(1000 - 224 - 20, (640 * 4) / 3) * 3) / 4}px`);
    // Picture first, the column on its right.
    expect(img.compareDocumentPosition(col) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("Save saves", () => {
    const { props } = show();
    fireEvent.click(btn("Save"));
    expect(props.onSave).toHaveBeenCalledTimes(1);
  });

  it("pressing Keep drawing or Lobby picks it", () => {
    const { props } = show();
    fireEvent.click(btn("Keep drawing"));
    fireEvent.click(btn("Lobby"));
    expect(props.onChoose).toHaveBeenNthCalledWith(1, "keep", true);
    expect(props.onChoose).toHaveBeenNthCalledWith(2, "lobby", true);
  });

  it('pressed Keep drawing: lilac "Not yet", "Waiting for your partner…"; pressing it again takes it back', () => {
    const { props } = show({ ask: { me: "keep", partner: null } });
    const pressed = btn("Not yet");
    expect(pressed.getAttribute("aria-pressed")).toBe("true");
    expect(lilac(pressed)).toBe(true);
    expect(yellow(pressed)).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("Waiting for your partner…");
    fireEvent.click(pressed);
    expect(props.onChoose).toHaveBeenCalledWith("keep", false);
  });

  it('pressed Lobby: "Not yet", waiting, with your partner\'s name when they gave one', () => {
    show({ ask: { me: "lobby", partner: null }, partner: "Sam" });
    expect(btn("Not yet")).toBeTruthy();
    expect(btn("Keep drawing")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Waiting for Sam…");
  });

  it('your partner\'s pick: "Your partner wants to keep drawing" in their ink, Not now and Agree (Agree on the right)', () => {
    const { props } = show({ ask: { me: null, partner: "keep" } });
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("Your partner wants to keep drawing");
    // Their ink in light; in dark, a lighter shade of it (the mockup's pink-ink is light pink there): readable on the
    // dark card (fidelity review).
    expect(status.style.getPropertyValue("--ask-ink")).toBe(INK);
    expect(status.style.getPropertyValue("--ask-ink-dark")).toBe(
      `color-mix(in srgb, ${INK} 40%, white)`,
    );
    expect(status.className).toContain("text-[var(--ask-ink)]");
    expect(status.className).toContain("dark:text-[var(--ask-ink-dark)]");
    const notNow = btn("Not now");
    const agree = btn("Agree");
    expect(notNow.compareDocumentPosition(agree) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(agree);
    expect(props.onChoose).toHaveBeenCalledWith("keep", true);
    fireEvent.click(notNow);
    expect(props.onNotNow).toHaveBeenCalledTimes(1);
  });

  it('…"Sam wants to go back to the lobby" with a name', () => {
    show({ ask: { me: null, partner: "lobby" }, partner: "Sam" });
    expect(screen.getByRole("status").textContent).toBe("Sam wants to go back to the lobby");
  });

  it('different picks: "You both need to pick the same one", no Not now or Agree', () => {
    show({ clash: true });
    expect(screen.getByRole("status").textContent).toBe("You both need to pick the same one");
    expect(screen.queryByRole("button", { name: "Agree" })).toBeNull();
  });

  it("nothing picked: the status line is empty", () => {
    show();
    expect(screen.getByRole("status").textContent).toBe("");
  });
});

describe("#80 P24: the last look on a phone", () => {
  it("no title; the picture, Save, then Keep drawing and Lobby side by side, the status, the feedback", () => {
    const { container } = show({ phone: true, w: 390, h: 600 });
    expect(screen.queryByRole("heading", { name: "Your Doodle" })).toBeNull();
    const img = screen.getByRole("img", { name: "What you drew together" });
    const save = btn("Save");
    const keep = btn("Keep drawing");
    const lobby = btn("Lobby");
    expect(img.compareDocumentPosition(save) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(keep.parentElement).toBe(lobby.parentElement);
    expect(keep.parentElement!.className).toContain("grid-cols-2");
    expect(screen.getByText("How was your date?")).toBeTruthy();
    expect(img.style.width).toBe(`${Math.min(390, ((600 - 250) * 4) / 3)}px`);
    expect(container.querySelector("[data-last-column]")).toBeNull();
  });
});
