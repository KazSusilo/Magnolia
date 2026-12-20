import type { Metadata } from "next";
import { RoomLobby } from "@/features/mockup-cubes/RoomLobby";

// MOCKUP (exp/cube-count-mockups): the room's lobby with Stacked in it.
export const metadata: Metadata = { title: "Your room (mockup) · Magnolia" };

export default function CubesLobbyPage() {
  return <RoomLobby />;
}
