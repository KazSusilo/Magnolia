import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { getSeatKey, saveSeatKey } from "@/features/rooms/storage";
import { RejoinCard } from "./RejoinCard";

describe("RejoinCard", () => {
  it("shows nothing when you haven't been in a booth", () => {
    const { container } = render(<RejoinCard />);
    expect(container).toBeEmptyDOMElement();
  });

  it("offers to rejoin your last booth", () => {
    saveSeatKey("ABCDEF", "k".repeat(43));
    render(<RejoinCard />);
    expect(screen.getByText("ABC-DEF")).toBeInTheDocument();
    // #25 P7 (review): it says room.
    expect(screen.getByRole("region", { name: "Rejoin your room" })).toHaveTextContent(
      "You were just in room ABC-DEF",
    );
    expect(screen.getByRole("link", { name: "Rejoin" })).toHaveAttribute("href", "/room/ABCDEF");
  });

  it("can be dismissed (your seat key is kept)", () => {
    saveSeatKey("ABCDEF", "k".repeat(43));
    render(<RejoinCard />);
    act(() => fireEvent.click(screen.getByRole("button", { name: "Dismiss" })));
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(getSeatKey("ABCDEF")).not.toBeNull();
  });
});
