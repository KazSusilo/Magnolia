import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DISPLAY_NAME_KEY } from "./displayName";
import { RoomView } from "./RoomView";

describe("RoomView", () => {
  it("shows the formatted code and share link", () => {
    render(<RoomView code="ABCDEF" />);
    expect(screen.getByTestId("room-code")).toHaveTextContent("ABC-DEF");
    expect(screen.getByText(`${window.location.origin}/photobooth/ABCDEF`)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/waiting for your partner/i);
  });

  it("copies the link", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    render(<RoomView code="ABCDEF" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
    });
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/photobooth/ABCDEF`);
    expect(screen.getByRole("button", { name: "Copied!" })).toBeInTheDocument();
  });

  it("lets you add and change your name", () => {
    render(<RoomView code="ABCDEF" />);
    fireEvent.click(screen.getByRole("button", { name: /add name/i }));
    fireEvent.change(screen.getByLabelText("Your name"), { target: { value: "Alex" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBe("Alex");
    expect(screen.getByText("You (Alex)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /edit name/i })).toBeInTheDocument();
  });
});
