import type { Metadata } from "next";
import { PerfectPitchLobby } from "@/features/perfect-pitch/PerfectPitchLobby";

// MOCKUP (exp/perfect-pitch-mockups).
export const metadata: Metadata = { title: "Perfect Pitch · Magnolia" };

export default function PerfectPitchPage() {
  return <PerfectPitchLobby />;
}
