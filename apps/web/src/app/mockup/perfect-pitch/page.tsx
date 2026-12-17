import type { Metadata } from "next";
import { PerfectPitchGame } from "@/features/perfect-pitch/PerfectPitchGame";

// MOCKUP (exp/perfect-pitch-mockups).
export const metadata: Metadata = { title: "Perfect Pitch (mockup) · Magnolia" };

export default function PerfectPitchMockupPage() {
  return <PerfectPitchGame />;
}
