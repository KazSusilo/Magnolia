import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

  it("only links to available activities", () => {
    render(<HomePage />);
    const links = screen.getAllByRole("link");
    const available = ACTIVITIES.filter((a) => a.status === "available");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(available.map((a) => a.href));
  });
});
