import type { Metadata } from "next";
import { Suspense } from "react";
import { DoodleMockup } from "@/features/mockup-doodle/Doodle";
import { MockupPanel } from "@/features/mockup-doodle/Panel";

// MOCKUP (exp/doodle-mockups): Doodle in a room, with a pretend partner. Not wired to the room.
export const metadata: Metadata = { title: "Doodle (mockup) · Magnolia" };

const STYLE = `
@media (prefers-reduced-motion: no-preference) {
  .dd-pop { animation: dd-pop 260ms cubic-bezier(0.2, 0.8, 0.2, 1.3) both; }
  @keyframes dd-pop { from { opacity: 0; transform: scale(0.85); } to { opacity: 1; transform: scale(1); } }
  .doodle-pen { transition: opacity 150ms ease; }
}
.doodle-pen { transition: opacity 250ms ease; }
.doodle-pen[data-state="hidden"] { opacity: 0; }
.doodle-pen[data-state="dim"] { opacity: 0.4; }
.doodle-pen[data-flip="yes"] .doodle-tag { left: auto; right: 0.625rem; }
.doodle-size { accent-color: var(--foreground); }
.doodle-thin::-webkit-slider-thumb { width: 18px; height: 18px; }
`;

export default function DoodleMockupPage() {
  return (
    <>
      <style>{STYLE}</style>
      <Suspense>
        <DoodleMockup />
      </Suspense>
      <MockupPanel />
    </>
  );
}
