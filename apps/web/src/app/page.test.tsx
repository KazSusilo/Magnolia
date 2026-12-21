import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import root from "../../../../package.json";
import { ACTIVITIES } from "@/features/activities/activities";
import HomePage from "./page";

describe("HomePage", () => {
  it("shows the app name", () => {
    render(<HomePage />);
    expect(screen.getByRole("heading", { level: 1, name: "Magnolia" })).toBeInTheDocument();
  });

  it("lists every activity", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items).toHaveLength(ACTIVITIES.length);
    for (const activity of ACTIVITIES) {
      expect(screen.getByText(activity.name)).toBeInTheDocument();
    }
  });

  it("#01 P2: the six activities appear in the agreed order: Photobooth, Colour Match, Suit Yourself, Dialed In, Stacked, Doodle (changed by #32 P2; by #58 P11: the live ones first; by #62: Suit Yourself in Word Chain's place; by #66: Dialed In fourth; by #72: Stacked fifth)", () => {
    render(<HomePage />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    const agreed = [
      "Photobooth",
      "Colour Match",
      "Suit Yourself",
      "Dialed In",
      "Stacked",
      "Doodle",
    ];
    expect(items).toHaveLength(6);
    // Card n carries the n-th name (as its own text, not just somewhere in a description).
    expect(agreed.map((name) => items.findIndex((i) => within(i).queryByText(name)))).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });

  it("only links to available activities (changed by #52 P7: the activity list's links; the footer has Privacy)", () => {
    render(<HomePage />);
    const links = within(screen.getByRole("list")).getAllByRole("link");
    const available = ACTIVITIES.filter((a) => a.status === "available");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(available.map((a) => a.href));
  });
});

describe("#48 P10: the version on the home page", () => {
  it("shows the released version (the top-level package.json's, which each release updates), like v1.0.0", () => {
    render(<HomePage />);
    expect(root.version).toMatch(/^\d+\.\d+\.\d+$/);
    const version = screen.getByText(`v${root.version}`);
    // Small and grey, in the corner.
    expect(version).toHaveClass("text-xs", "text-ink-soft", "absolute", "right-5", "bottom-5");
  });
});
