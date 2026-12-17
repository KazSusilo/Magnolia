import type { Metadata } from "next";
import { Suspense } from "react";
import { SuitYourselfLobby } from "@/features/suit-yourself/SuitYourselfLobby";

export const metadata: Metadata = { title: "Suit Yourself · Magnolia" };

export default function SuitYourselfPage() {
  return (
    <Suspense>
      <SuitYourselfLobby />
    </Suspense>
  );
}
