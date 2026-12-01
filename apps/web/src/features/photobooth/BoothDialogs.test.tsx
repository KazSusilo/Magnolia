import { isValidRoomCode } from "@magnolia/shared";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CreateBoothDialog } from "./CreateBoothDialog";
import { DISPLAY_NAME_KEY } from "./displayName";
import { JoinBoothDialog } from "./JoinBoothDialog";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

beforeEach(() => push.mockReset());

describe("CreateBoothDialog", () => {
  it("creates a booth with a valid code and remembers the name", () => {
    render(<CreateBoothDialog open onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: " Alex " } });
    fireEvent.click(screen.getByRole("button", { name: "Create booth" }));

    expect(push).toHaveBeenCalledOnce();
    const url = push.mock.calls[0]![0] as string;
    expect(url).toMatch(/^\/photobooth\/[A-Z0-9]{6}$/);
    expect(isValidRoomCode(url.split("/").pop()!)).toBe(true);
    expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBe("Alex");
  });

  it("pre-fills the remembered name", () => {
    localStorage.setItem(DISPLAY_NAME_KEY, "Sam");
    render(<CreateBoothDialog open onClose={() => {}} />);
    expect(screen.getByLabelText(/your name/i)).toHaveValue("Sam");
  });

  it("renders nothing inside when closed", () => {
    render(<CreateBoothDialog open={false} onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "Create booth" })).not.toBeInTheDocument();
  });
});

describe("JoinBoothDialog", () => {
  const codeInput = () => screen.getByLabelText("Booth code");
  const join = () => fireEvent.click(screen.getByRole("button", { name: "Join booth" }));

  it("formats the code as you type", () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: "abcd" } });
    expect(codeInput()).toHaveValue("ABC-D");
  });

  it("joins with a typo-friendly code", () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: " abc-def " } });
    join();
    expect(push).toHaveBeenCalledWith("/photobooth/ABCDEF");
  });

  it("explains short codes only after trying to join", () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: "abc" } });
    expect(codeInput()).not.toHaveAttribute("aria-invalid");
    join();
    expect(push).not.toHaveBeenCalled();
    expect(codeInput()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/6 characters, like ABC-DEF/)).toBeInTheDocument();
  });

  it("points out characters codes never use straight away", () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: "ab0" } });
    expect(screen.getByText(/never use 0, O, 1 or I/)).toBeInTheDocument();
    join();
    expect(push).not.toHaveBeenCalled();
  });
});
