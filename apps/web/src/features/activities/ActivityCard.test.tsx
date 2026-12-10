import { render, screen } from "@testing-library/react";
import { Camera } from "lucide-react";
import { describe, expect, it } from "vitest";
import { ActivityCard } from "./ActivityCard";
import type { Activity } from "./activities";

const base: Activity = {
  id: "test",
  name: "Test Activity",
  description: "A test description.",
  status: "available",
  href: "/test",
  accent: "pink",
  icon: Camera,
  about: "About it.",
  time: "A while",
  group: "make",
};

describe("ActivityCard", () => {
  it("renders an available activity as a link", () => {
    render(<ActivityCard activity={base} />);
    const link = screen.getByRole("link", { name: /test activity/i });
    expect(link).toHaveAttribute("href", "/test");
    expect(link).toHaveTextContent("A test description.");
    expect(screen.queryByText("Coming soon")).not.toBeInTheDocument();
  });

  it("renders a coming-soon activity as disabled, not a link", () => {
    render(<ActivityCard activity={{ ...base, status: "coming-soon" }} />);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText("Coming soon")).toBeInTheDocument();
    expect(screen.getByText("Test Activity").closest("[aria-disabled]")).toHaveAttribute(
      "aria-disabled",
      "true",
    );
  });
});
