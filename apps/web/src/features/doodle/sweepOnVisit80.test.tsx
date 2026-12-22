import { act, render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/**
 * #80 P10: Doodle's copies on this device are tidied on every later visit (the lobby or anything showing Rejoin, and
 * the room page): those for rooms this browser no longer has a seat key for, or older than 8 hours.
 */
const sweep = vi.fn(async () => {});
vi.mock("@/features/doodle/copy", () => ({ sweepDoodleCopiesOnVisit: sweep }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock("@/features/photobooth/RoomView", () => ({ RoomView: () => <p>Room</p> }));

import { RoomPage } from "@/features/rooms/RoomPage";
import { useRecentRoom } from "@/features/rooms/storage";

describe("#80 P10: the device copies' sweep on a visit", () => {
  it("positive: anything showing Rejoin (the lobby) sweeps them", async () => {
    sweep.mockClear();
    renderHook(() => useRecentRoom());
    await vi.waitFor(() => expect(sweep).toHaveBeenCalled());
  });

  it("positive: opening a room's page sweeps them", async () => {
    sweep.mockClear();
    window.history.replaceState(null, "", "/room/ABCDEF");
    render(<RoomPage />);
    await act(async () => {});
    await vi.waitFor(() => expect(sweep).toHaveBeenCalled());
    window.history.replaceState(null, "", "/");
  });
});
