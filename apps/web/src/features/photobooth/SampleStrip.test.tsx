import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ClassicStrip, HalfShotStrip, StripPreview } from "./SampleStrip";

describe("sample strips", () => {
  it("classic strip has 8 photos (2 people x 4 shots)", () => {
    const { container } = render(<ClassicStrip />);
    expect(container.querySelectorAll(".aspect-\\[4\\/3\\]")).toHaveLength(8);
  });

  it("half-shots strip has 4 combined frames", () => {
    const { container } = render(<HalfShotStrip />);
    expect(container.querySelectorAll(".aspect-\\[4\\/3\\]")).toHaveLength(4);
  });

  it("preview is described for screen readers (changed by #32 P4: a 2 cut card and a strip)", () => {
    render(<StripPreview />);
    expect(
      screen.getByRole("img", { name: "A sample 2 cut photo card and a photo strip" }),
    ).toBeInTheDocument();
  });
});
