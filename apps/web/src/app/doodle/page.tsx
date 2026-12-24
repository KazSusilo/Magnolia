import type { Metadata } from "next";
import { Suspense } from "react";
import { DoodleLobby } from "@/features/doodle/DoodleLobby";

export const metadata: Metadata = { title: "Doodle · Magnolia" };

/** #83 (#80 P26, D13): Doodle's own page is /doodle; the code's id stays `draw`. */
export default function DoodlePage() {
  return (
    <Suspense>
      <DoodleLobby />
    </Suspense>
  );
}
