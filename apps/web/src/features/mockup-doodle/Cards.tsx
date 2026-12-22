"use client";
/* eslint-disable @next/next/no-img-element -- (a mockup: the last look shows a picture made on the page) */

// MOCKUP (exp/doodle-mockups), round 3: the start card (pick the paper's colour and pattern, both Ready) and the last
// look (the picture big on the left; Save as picture, Keep drawing yellow, Lobby lilac and the site's "How was your
// date?" in a column on its right; on a phone, the picture then the buttons).
import { Download } from "lucide-react";
import { button, panel } from "@/components/ui/styles";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { ReadyBox } from "@/features/photobooth/LayoutStep";
import { getBooth } from "@/lib/analytics";
import { samePaper, type Paper } from "./paint";
import { Dot, type Pal } from "./parts";
import { PaperPicker } from "./Toolbar";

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
  const agree = samePaper(mine, theirs);
  return (
    <section className={`${panel} flex w-full max-w-md flex-col items-center gap-4 p-6`}>
      <h2 className="text-2xl font-extrabold">Doodle</h2>
      <p className="max-w-sm text-center text-sm text-ink-soft">
        Draw on the same page at the same time, as long as you like
      </p>
      <div className="flex w-full max-w-xs flex-col gap-2">
        <p className="text-center text-sm font-bold text-ink-soft">Paper</p>
        <PaperPicker
          paper={mine}
          theirs={theirs}
          onPick={onPick}
          dots={(m, t) =>
            (m || t) && (
              <span aria-hidden className="absolute -top-1 -right-1 flex -space-x-1">
                {m && <Dot c={me.colour} />}
                {t && <Dot c={them.colour} />}
              </span>
            )
          }
        />
        <p className="text-center text-xs text-ink-soft">
          You can switch it any time from the toolbar
        </p>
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
  phone,
  w,
  h,
  onSave,
  onKeep,
  onLobby,
}: {
  src: string | null;
  phone: boolean;
  /** (The space it has: the picture is sized to it, as big as the buttons leave room for.) */
  w: number;
  h: number;
  onSave: () => void;
  onKeep: () => void;
  onLobby: () => void;
}) {
  const COL = 224;
  const picW = phone ? Math.min(w, ((h - 236) * 4) / 3) : Math.min(w - COL - 20, (h * 4) / 3);
  const img = src && (
    <img
      src={src}
      alt="What you drew together"
      width={Math.round(picW)}
      height={Math.round((picW * 3) / 4)}
      className="mx-auto shrink-0 rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
      style={{ width: picW, height: (picW * 3) / 4 }}
    />
  );
  // The owner's pattern: the wanted one (Keep drawing, as Again) yellow; Lobby lilac.
  const buttons = (
    <>
      <button type="button" className={`${button.primary} h-11 w-full`} onClick={onKeep}>
        Keep drawing
      </button>
      <button type="button" className={`${button.secondary} h-11 w-full`} onClick={onLobby}>
        Lobby
      </button>
    </>
  );
  const saveBtn = (
    <button type="button" className={`${button.secondary} h-11 w-full`} onClick={onSave}>
      <Download aria-hidden className="size-4" /> Save as picture
    </button>
  );
  // (The site's own "How was your date?", as at the end of Stacked.)
  const feedback = (
    <div className="w-full [&>div]:mt-0 [&>div]:pt-3">
      <DateFeedback booth={getBooth()} />
    </div>
  );
  if (phone)
    return (
      <div className="flex flex-col gap-2.5" style={{ width: w }}>
        {img}
        {saveBtn}
        <div className="grid grid-cols-2 gap-2">{buttons}</div>
        {feedback}
      </div>
    );
  return (
    <div className="flex items-center gap-5">
      {img}
      <div className="flex shrink-0 flex-col gap-2.5" style={{ width: COL }}>
        <h2 className="mb-1 text-2xl font-extrabold">Your doodle</h2>
        {saveBtn}
        {buttons}
        {feedback}
      </div>
    </div>
  );
}
