"use client";

import Link from "next/link";
import { button } from "@/components/ui/styles";
import { ThemeToggle } from "@/features/theme/theme";
import { NoticeA, PillB, ROOM_TIME_KEY, useRoomTimeMock, type RoomTimeMock } from "./RoomTime";

const OPTIONS: Array<[RoomTimeMock, string]> = [
  ["", "Off (as today)"],
  ["A", "A: a notice under the top bar (Doodle's notice line)"],
  ["B", "B: a countdown pill by the room code (4:59)"],
  ["B1", "B, last minute (0:59, yellow)"],
  ["C", "C: a toast at 5 minutes"],
  ["C1", "C: the toast again at 1 minute"],
  ["end", "The room's time is up (end screen)"],
];

/**
 * MOCKUP ONLY: the room-time warning's options. The choice is kept on this browser (localStorage); every room you
 * open here shows it, in the lobby and every activity. Fixed words and times: nothing comes from the server.
 */
export function RoomTimePicker() {
  const mock = useRoomTimeMock();
  const set = (v: RoomTimeMock) => {
    if (v) localStorage.setItem(ROOM_TIME_KEY, v);
    else localStorage.removeItem(ROOM_TIME_KEY);
    window.dispatchEvent(new StorageEvent("storage"));
  };
  return (
    <div className="relative mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-5 py-12">
      <ThemeToggle className="absolute top-5 right-5" />
      <h1 className="font-hand text-5xl font-bold">Room time warning</h1>
      <p className="text-ink-soft">
        Mockup only. Pick an option, then open a room on this browser. It shows about 5 minutes
        before the room&apos;s time runs out.
      </p>
      <div className="flex flex-col gap-2" role="radiogroup" aria-label="Option">
        {OPTIONS.map(([v, label]) => (
          <button
            key={v || "off"}
            type="button"
            role="radio"
            aria-checked={mock === v}
            onClick={() => set(v)}
            className={
              mock === v ? `${button.primary} justify-start` : `${button.secondary} justify-start`
            }
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <NoticeA />
        <PillB />
        <PillB last />
      </div>
      <Link href="/photobooth?action=create" className={button.primary}>
        Create a room
      </Link>
    </div>
  );
}
