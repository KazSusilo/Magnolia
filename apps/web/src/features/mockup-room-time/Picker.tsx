"use client";

import Link from "next/link";
import { button } from "@/components/ui/styles";
import { ThemeToggle } from "@/features/theme/theme";
import { Pill } from "./RoomTime";

/**
 * MOCKUP ONLY: how to try the room-time warning. In any room, the "Mockup controls" panel (bottom left) triggers each
 * option by hand; nothing comes from the server and the real limits are untouched.
 */
export function RoomTimePicker() {
  return (
    <div className="relative mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-5 py-12">
      <ThemeToggle className="absolute top-5 right-5" />
      <h1 className="font-hand text-5xl font-bold">Room time warning</h1>
      <p className="text-ink-soft">
        Mockup only. Open a room, then use <b>Mockup controls</b> at the bottom left to show the
        5-minute warning (a note that turns into a timer in the top bar), the last minute (red), or
        the end page, and compare five ways for the note to turn into the timer. Each window has its
        own panel.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Pill left={299} />
        <Pill left={59} />
      </div>
      <Link href="/photobooth?action=create" className={button.primary}>
        Create a room
      </Link>
    </div>
  );
}
