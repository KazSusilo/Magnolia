import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ComingSoon } from "./ComingSoon";

describe("ComingSoon", () => {
  it("shows the app name", () => {
    render(<ComingSoon />);
    expect(screen.getByRole("heading", { name: "Magnolia" })).toBeInTheDocument();
  });
});
