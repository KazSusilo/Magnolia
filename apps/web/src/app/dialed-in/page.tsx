import type { Metadata } from "next";
import { Suspense } from "react";
import { DialedInLobby } from "@/features/dialed-in/DialedInLobby";

export const metadata: Metadata = { title: "Dialed In · Magnolia" };

export default function DialedInPage() {
  return (
    <Suspense>
      <DialedInLobby />
    </Suspense>
  );
}
