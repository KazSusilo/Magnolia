import type { Metadata } from "next";
import { Suspense } from "react";
import { PhotoboothLobby } from "@/features/photobooth/PhotoboothLobby";

export const metadata: Metadata = { title: "Photobooth · Magnolia" };

export default function PhotoboothPage() {
  // The lobby reads ?action= from the URL, which needs a Suspense boundary for static rendering.
  return (
    <Suspense>
      <PhotoboothLobby />
    </Suspense>
  );
}
