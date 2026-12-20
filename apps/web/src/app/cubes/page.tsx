import type { Metadata } from "next";
import { CubesLobby } from "@/features/mockup-cubes/CubesLobby";

// MOCKUP (exp/cube-count-mockups): the game's own page.
export const metadata: Metadata = { title: "Count the cubes (mockup) · Magnolia" };

export default function CubesPage() {
  return <CubesLobby />;
}
