"use client";

import { formatRoomCode } from "@magnolia/shared";
import { X } from "lucide-react";
import Link from "next/link";
import { button } from "@/components/ui/styles";
import { dismissRecentRoom, useRecentRoom } from "@/features/rooms/storage";
import { roomPath } from "@/features/rooms/roomLinks";

/** "You were just in room ABC-DEF: rejoin?" Shown while this browser still holds that booth's seat key. */
export function RejoinCard() {
  const code = useRecentRoom();
  if (!code) return null;
  return (
    <div
      role="region"
      aria-label="Rejoin your room"
      className="flex items-center gap-3 rounded-md border-[1.5px] border-dashed border-ink bg-blue-tint/60 px-4 py-3"
    >
      <p className="flex-1 text-sm">
        You were just in room <span className="font-mono font-bold">{formatRoomCode(code)}</span>
      </p>
      <Link href={roomPath(code)} className={button.secondary}>
        Rejoin
      </Link>
      <button
        type="button"
        onClick={dismissRecentRoom}
        aria-label="Dismiss"
        className="rounded-md p-1 text-ink-soft transition hover:text-ink focus-visible:outline-2 focus-visible:outline-blue"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
