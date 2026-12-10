import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckResult, CreateResult } from "@/features/rooms/api";
import { getSeatKey } from "@/features/rooms/storage";
import { CreateBoothDialog } from "./CreateBoothDialog";
import { DISPLAY_NAME_KEY } from "./displayName";
import { JoinBoothDialog } from "./JoinBoothDialog";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const createRoom = vi.fn<(token: string) => Promise<CreateResult>>();
const checkRoom = vi.fn<(code: string, token?: string) => Promise<CheckResult>>();
vi.mock("@/features/rooms/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/rooms/api")>()),
  createRoom: (token: string) => createRoom(token),
  checkRoom: (code: string, token?: string) => checkRoom(code, token),
}));

// A stand-in for the human check: a button that "passes" it, and a counter for fresh-token requests.
let resets = 0;
vi.mock("@/features/rooms/Turnstile", () => ({
  Turnstile: (props: { onToken: (t: string | null) => void; resetSignal?: number }) => {
    resets = props.resetSignal ?? 0;
    return (
      <button type="button" onClick={() => props.onToken(`token-${resets}`)}>
        pass human check
      </button>
    );
  },
}));

beforeEach(() => {
  push.mockReset();
  createRoom.mockReset();
  checkRoom.mockReset();
  resets = 0;
});

const passHumanCheck = () =>
  fireEvent.click(screen.getByRole("button", { name: "pass human check" }));

describe("CreateBoothDialog", () => {
  // (The button says "Create" since #32 P5; "Creating…" while busy.)
  const create = () => screen.getByRole("button", { name: /^(create|creating…)$/i });

  it("waits for the human check before you can create", () => {
    render(<CreateBoothDialog open onClose={() => {}} />);
    expect(create()).toBeDisabled();
    expect(screen.getByText(/checking you're a person/i)).toBeInTheDocument();
    passHumanCheck();
    expect(create()).toBeEnabled();
  });

  it("creates the room on the server, keeps the seat key, remembers the name, opens the room", async () => {
    createRoom.mockResolvedValue({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });
    render(<CreateBoothDialog open onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText(/your name/i), { target: { value: " Alex " } });
    passHumanCheck();
    await act(async () => fireEvent.click(create()));

    expect(createRoom).toHaveBeenCalledWith("token-0");
    expect(getSeatKey("ABCDEF")).toBe("k".repeat(43));
    expect(localStorage.getItem(DISPLAY_NAME_KEY)).toBe("Alex");
    expect(push).toHaveBeenCalledWith("/room/ABCDEF");
  });

  it("explains a refusal and gets a fresh human check for the next try", async () => {
    createRoom.mockResolvedValue({ ok: false, problem: "too-many-rooms", retryAfterSeconds: 7200 });
    render(<CreateBoothDialog open onClose={() => {}} />);
    passHumanCheck();
    await act(async () => fireEvent.click(create()));

    expect(screen.getByRole("alert")).toHaveTextContent(
      "You've made a lot of rooms today. Try again in 2 hours.",
    );
    expect(resets).toBe(1);
    expect(create()).toBeDisabled(); // the used token was thrown away
    expect(push).not.toHaveBeenCalled();
  });

  it("pre-fills the remembered name", () => {
    localStorage.setItem(DISPLAY_NAME_KEY, "Sam");
    render(<CreateBoothDialog open onClose={() => {}} />);
    expect(screen.getByLabelText(/your name/i)).toHaveValue("Sam");
  });

  it("renders nothing inside when closed", () => {
    render(<CreateBoothDialog open={false} onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: "Create room" })).not.toBeInTheDocument();
  });
});

describe("JoinBoothDialog", () => {
  const codeInput = () => screen.getByLabelText("Room code");
  const join = () =>
    act(async () => fireEvent.click(screen.getByRole("button", { name: /^(join|checking…)$/i }))); // ("Join" since #32 P6)

  it("#06 P7: the Create pop-up's focus starts on the name field (not the Close button)", () => {
    render(<CreateBoothDialog open onClose={() => {}} />);
    expect(screen.getByRole("textbox", { name: /your name/i })).toHaveFocus();
  });

  it("#06 P7: with no remembered name, focus starts on the code box (the name, on top, is optional)", () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    const name = screen.getByRole("textbox", { name: /your name/i });
    expect(codeInput()).toHaveFocus();
    expect(
      name.compareDocumentPosition(codeInput()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("#06 P7: with a remembered name, focus goes straight to the code box", () => {
    localStorage.setItem("magnolia:displayName", "Sam");
    render(<JoinBoothDialog open onClose={() => {}} />);
    expect(screen.getByRole("textbox", { name: /your name/i })).toHaveValue("Sam");
    expect(codeInput()).toHaveFocus();
  });

  it("formats the code as you type", () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: "abcd" } });
    expect(codeInput()).toHaveValue("ABC-D");
  });

  it("checks a typo-friendly code with the server, then opens the room", async () => {
    checkRoom.mockResolvedValue({ ok: true });
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: " abc-def " } });
    await join();
    expect(checkRoom).toHaveBeenCalledWith("ABCDEF", undefined);
    expect(push).toHaveBeenCalledWith("/room/ABCDEF");
  });

  it("a wrong code stays in the pop-up with the attempts left (changed by #32 P6: the wording)", async () => {
    checkRoom.mockResolvedValue({ ok: false, problem: "room-not-found", attemptsLeft: 2 });
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: "ZZZZZZ" } });
    await join();
    expect(codeInput()).toHaveAttribute("aria-invalid", "true");
    expect(
      screen.getByText("No room with that code, check with your partner (2 tries left)"),
    ).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();

    fireEvent.change(codeInput(), { target: { value: "ZZZZZY" } }); // typing clears the message
    expect(screen.queryByText(/tries left/)).not.toBeInTheDocument();
  });

  it("a busy network shows the human check, then retries with its token", async () => {
    checkRoom.mockResolvedValueOnce({ ok: false, problem: "challenge-required" });
    checkRoom.mockResolvedValueOnce({ ok: true });
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: "ABCDEF" } });
    await join();
    expect(screen.getByText(/confirm you're a person/)).toBeInTheDocument();
    await act(async () => passHumanCheck());
    expect(checkRoom).toHaveBeenLastCalledWith("ABCDEF", "token-0");
    expect(push).toHaveBeenCalledWith("/room/ABCDEF");
  });

  it("a short code: only on Join, without asking the server, 'No room with that code' (changed by #32 P6, P39: the wording)", async () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: "abc" } });
    expect(codeInput()).not.toHaveAttribute("aria-invalid");
    await join();
    expect(checkRoom).not.toHaveBeenCalled();
    expect(codeInput()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("No room with that code, check with your partner")).toBeInTheDocument();
  });

  it("a code that can't be right: nothing while you type, 'No room with that code' on Join, never which characters codes leave out (changed by #32 P6, P39)", async () => {
    render(<JoinBoothDialog open onClose={() => {}} />);
    fireEvent.change(codeInput(), { target: { value: "ab0" } });
    expect(codeInput()).not.toHaveAttribute("aria-invalid");
    expect(screen.getByText("6 characters")).toBeInTheDocument();
    expect(screen.queryByText(/0, O, 1|never use|isn't a room code/)).not.toBeInTheDocument();
    await join();
    expect(checkRoom).not.toHaveBeenCalled();
    expect(codeInput()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("No room with that code, check with your partner")).toBeInTheDocument();
  });
});
