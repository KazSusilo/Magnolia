import type { Metadata } from "next";
import { CubeCount } from "@/features/mockup-cubes/CubeCount";

// MOCKUP (exp/cube-count-mockups).
export const metadata: Metadata = { title: "Count the cubes (mockup) · Magnolia" };

export default function CubesMockupPage() {
  return <CubeCount />;
}
