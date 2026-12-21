import type { Metadata } from "next";
import { Suspense } from "react";
import { StackedLobby } from "@/features/stacked/StackedLobby";

export const metadata: Metadata = { title: "Stacked · Magnolia" };

export default function StackedPage() {
  return (
    <Suspense>
      <StackedLobby />
    </Suspense>
  );
}
