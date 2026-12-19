import type { Metadata } from "next";
import { ShapeMaker } from "@/features/mockup-shapes/ShapeMaker";

// MOCKUP (exp/shape-cut-mockups).
export const metadata: Metadata = { title: "Shapes (mockup) · Magnolia" };

export default function ShapesMockupPage() {
  return <ShapeMaker />;
}
