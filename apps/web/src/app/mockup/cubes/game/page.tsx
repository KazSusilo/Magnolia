import type { Metadata } from "next";
import { CubesGame } from "@/features/mockup-cubes/CubesGame";

// MOCKUP (exp/cube-count-mockups): the game in a room.
export const metadata: Metadata = { title: "Count the cubes, in a room (mockup) · Magnolia" };

export default function CubesGamePage() {
  return <CubesGame />;
}
