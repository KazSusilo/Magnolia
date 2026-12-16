import type { Metadata } from "next";
import { Suspense } from "react";
import { ColourMatchLobby } from "@/features/colour-match/ColourMatchLobby";

export const metadata: Metadata = { title: "Colour Match · Magnolia" };

export default function ColourMatchPage() {
  return (
    <Suspense>
      <ColourMatchLobby />
    </Suspense>
  );
}
