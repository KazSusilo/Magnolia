import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** #44 P1: the room page is one static page that reads the code from the address in the browser. */
const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, push: vi.fn() }) }));
vi.mock("@/features/photobooth/RoomView", () => ({
  RoomView: ({ code }: { code: string }) => <p>Room {code}</p>,
}));

import RoomPage from "./page";

function at(path: string) {
  window.history.replaceState(null, "", path);
}
beforeEach(() => replace.mockClear());
afterEach(() => at("/"));

describe("#44 P1: the room page reads its code in the browser", () => {
  it("/room/ABCDEF opens room ABCDEF", async () => {
    at("/room/ABCDEF");
    render(<RoomPage />);
    await act(async () => {});
    expect(screen.getByText("Room ABCDEF")).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it("a lowercase or dashed link is tidied to /room/ABCDEF (as the server did)", async () => {
    at("/room/abc-def");
    render(<RoomPage />);
    await act(async () => {});
    expect(replace).toHaveBeenCalledWith("/room/ABCDEF");
  });

  it("extra parts after the code are tidied away (review)", async () => {
    at("/room/ABCDEF/extra");
    render(<RoomPage />);
    await act(async () => {});
    expect(replace).toHaveBeenCalledWith("/room/ABCDEF");
  });

  it.each(["/room/!!!", "/room/AB", "/room/%E0%A4%A", "/room/"])(
    "%s says the code doesn't look right",
    async (path) => {
      at(path);
      render(<RoomPage />);
      await act(async () => {});
      expect(
        screen.getByRole("heading", { name: /that code doesn.t look right/i }),
      ).toBeInTheDocument();
    },
  );
});
