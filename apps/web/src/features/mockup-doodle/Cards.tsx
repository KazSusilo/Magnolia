"use client";
/* eslint-disable @next/next/no-img-element -- (a mockup: the last look shows a picture made on the page) */

// MOCKUP (exp/doodle-mockups), round 2: the start card (pick the paper, both Ready) and the last look (Save as
// picture, Lobby lilac, Keep drawing yellow, and the site's "How was your date?").
import { Download } from "lucide-react";
import { button, panel } from "@/components/ui/styles";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { ReadyBox } from "@/features/photobooth/LayoutStep";
import { getBooth } from "@/lib/analytics";
import { PAPERS, type Paper } from "./paint";
import { Dot, type Pal } from "./parts";
import { PaperSwatch } from "./Toolbar";

export function StartCard({
  mine,
  theirs,
  onPick,
  ready,
  onReady,
  me,
  them,
  partner,
}: {
  mine: Paper;
  theirs: Paper;
  onPick: (p: Paper) => void;
  ready: { host: boolean; guest: boolean };
  onReady: (r: boolean) => void;
  me: Pal;
  them: Pal;
  partner: string;
}) {
  const agree = mine === theirs;
  return (
    <section className={`${panel} flex w-full max-w-lg flex-col items-center gap-4 p-6`}>
      <h2 className="text-2xl font-extrabold">Doodle</h2>
      <p className="max-w-sm text-center text-sm text-ink-soft">
        Draw on the same page at the same time, as long as you like
      </p>
      <div role="group" aria-label="Paper" className="flex flex-col items-center gap-2">
        <p className="text-sm font-bold text-ink-soft">Paper</p>
        <div className="flex flex-wrap justify-center gap-1.5">
          {(Object.keys(PAPERS) as Paper[]).map((k) => {
            const m = k === mine;
            const t = k === theirs;
            return (
              <button
                key={k}
                type="button"
                aria-pressed={m}
                data-mine={m || undefined}
                data-theirs={t || undefined}
                onClick={() => onPick(k)}
                className={`press pick-pill relative flex items-center gap-2 rounded-2xl bg-card px-3 py-2.5 text-sm font-bold ${m ? "text-foreground" : "text-ink-soft hover:bg-secondary"}`}
              >
                <PaperSwatch paper={k} />
                {PAPERS[k].name}
                {(m || t) && (
                  <span aria-hidden className="absolute top-0 right-0 flex -space-x-1">
                    {m && <Dot c={me.colour} />}
                    {t && <Dot c={them.colour} />}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-ink-soft">You can switch it any time from the toolbar</p>
      </div>
      <ReadyBox
        you="host"
        ready={ready}
        partnerName={partner}
        onReady={onReady}
        disabled={!agree}
        note={!agree ? "Pick the same paper to start" : undefined}
      />
    </section>
  );
}

export function LastLook({
  src,
  onSave,
  onKeep,
  onLobby,
}: {
  src: string | null;
  onSave: () => void;
  onKeep: () => void;
  onLobby: () => void;
}) {
  return (
    <div className="flex size-full min-h-0 flex-col items-center gap-3">
      <h2 className="text-2xl font-extrabold">Your doodle</h2>
      <div className="relative min-h-0 w-full flex-1">
        {src && (
          <img
            src={src}
            alt="What you drew together"
            className="absolute inset-0 m-auto max-h-full max-w-full rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
          />
        )}
      </div>
      <button type="button" className={`${button.secondary} h-10`} onClick={onSave}>
        <Download aria-hidden className="size-4" /> Save as picture
      </button>
      {/* The owner's pattern: Lobby lilac; the wanted one (Keep drawing, as Again) yellow. */}
      <div className="grid w-80 max-w-full grid-cols-2 gap-2">
        <button type="button" className={`${button.secondary} h-11 w-full`} onClick={onLobby}>
          Lobby
        </button>
        <button type="button" className={`${button.primary} h-11 w-full`} onClick={onKeep}>
          Keep drawing
        </button>
      </div>
      {/* The site's own "How was your date?", as at the end of Stacked. */}
      <div className="w-full [&>div]:mt-0 [&>div]:pt-3">
        <DateFeedback booth={getBooth()} />
      </div>
    </div>
  );
}
