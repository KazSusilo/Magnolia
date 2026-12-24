"use client";
/* eslint-disable @next/next/no-img-element -- (the last look shows the page as a picture made in the browser) */

// #83 (#80 P24, D12): the last look, carried over from the mockup's Cards.tsx (exp/doodle-mockups 0beead6).
// Everything starts at the same height as the cameras: the picture big on the left; a column on its right with the
// title, Save, Keep drawing (yellow) and Lobby (lilac), each needing both of you (pressed, it reads "Not yet", lilac;
// your partner's pick shows "Your partner wants to keep drawing" with Not now and Agree, Agree on the right), and
// "How was your date?". On a phone: the picture, then the buttons. What's real here: the room's picks and clash, your
// partner's name, and their colour's ink for the status line (D12; the mockup's pink).
import type { CSSProperties } from "react";
import { Download } from "lucide-react";
import { button } from "@/components/ui/styles";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { getBooth } from "@/lib/analytics";

export type EndChoice = "keep" | "lobby";

/** The last look's column (the mockup's 224 px) and the gap before it. */
export const LAST_COLUMN = 224;
const COLUMN_GAP = 20;
/** On a phone: the room under the picture for Save, the buttons, the status and the feedback (the mockup's). */
const PHONE_BELOW = 250;

export interface LastLookProps {
  /** The page as it is now (a picture's address), or null until it's drawn. */
  src: string | null;
  phone: boolean;
  /** (The space it has: the picture is sized to it, as big as the buttons leave room for.) */
  w: number;
  h: number;
  onSave: () => void;
  /** Your pick and your partner's (the room's). */
  ask: { me: EndChoice | null; partner: EndChoice | null };
  /** You both picked, different ones (the room cleared both): "You both need to pick the same one". */
  clash: boolean;
  /** Press (or press again, `ready` false, to take it back); Agree is pressing your partner's. */
  onChoose: (c: EndChoice, ready: boolean) => void;
  /** Turning down your partner's pick. */
  onNotNow: () => void;
  /** Your partner's name ("" if they haven't given one: then "your partner"). */
  partner: string;
  /** Your partner's colour's ink: the status line when it's their pick (D12, as the request pop-up). */
  ink: string;
}

export function LastLook({
  src,
  phone,
  w,
  h,
  onSave,
  ask,
  clash,
  onChoose,
  onNotNow,
  partner,
  ink,
}: LastLookProps) {
  const Who = partner || "Your partner";
  const who = partner || "your partner";
  const picW = phone
    ? Math.min(w, ((h - PHONE_BELOW) * 4) / 3)
    : Math.min(w - LAST_COLUMN - COLUMN_GAP, (h * 4) / 3);
  const img = src && (
    <img
      src={src}
      alt="What you drew together"
      width={Math.round(picW)}
      height={Math.round((picW * 3) / 4)}
      className={`${phone ? "mx-auto" : ""} shrink-0 rounded-[18px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]`}
      style={{ width: picW, height: (picW * 3) / 4 }}
    />
  );
  // The owner's pattern: the wanted one (Keep drawing, as Again) yellow; Lobby lilac. A pressed one turns lilac,
  // "Not yet" (round 7). Both need both of you.
  const choice = (c: EndChoice) => {
    const pressed = ask.me === c;
    const wanted = c === "keep";
    const style = wanted && !pressed ? button.primary : button.secondary;
    return (
      <button
        key={c}
        type="button"
        aria-pressed={pressed}
        onClick={() => onChoose(c, !pressed)}
        className={`${style} h-11 w-full justify-center`}
      >
        {pressed ? "Not yet" : wanted ? "Keep drawing" : "Lobby"}
      </button>
    );
  };
  const status =
    clash || (ask.me && ask.partner && ask.me !== ask.partner)
      ? "You both need to pick the same one"
      : ask.me
        ? `Waiting for ${who}…`
        : ask.partner
          ? ask.partner === "lobby"
            ? `${Who} wants to go back to the lobby`
            : `${Who} wants to keep drawing`
          : null;
  const theirAsk = ask.partner && !ask.me && !clash ? ask.partner : null;
  const statusLine = (
    <div className="-my-1 flex min-h-5 flex-col gap-2">
      <p
        role="status"
        className={`text-sm ${theirAsk ? "font-semibold text-[var(--ask-ink)] dark:text-[var(--ask-ink-dark)]" : "text-ink-soft"}`}
        // (Their ink; in dark a lighter shade of it, as the mockup's pink-ink, so it reads on the dark card.)
        style={
          theirAsk
            ? ({
                "--ask-ink": ink,
                "--ask-ink-dark": `color-mix(in srgb, ${ink} 40%, white)`,
              } as CSSProperties)
            : undefined
        }
      >
        {status}
      </p>
      {theirAsk && (
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={`${button.secondary} h-9 px-3 py-0`} onClick={onNotNow}>
            Not now
          </button>
          <button
            type="button"
            className={`${button.primary} h-9 px-3 py-0`}
            onClick={() => onChoose(theirAsk, true)}
          >
            Agree
          </button>
        </div>
      )}
    </div>
  );
  const saveBtn = (
    <button type="button" className={`${button.secondary} h-11 w-full`} onClick={onSave}>
      <Download aria-hidden className="size-4" /> Save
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
      <div data-last-look className="flex flex-col gap-2.5" style={{ width: w }}>
        {img}
        {saveBtn}
        <div className="grid grid-cols-2 gap-2">
          {choice("keep")}
          {choice("lobby")}
        </div>
        {statusLine}
        {feedback}
      </div>
    );
  return (
    <div data-last-look className="flex items-start gap-5">
      {img}
      <div
        data-last-column
        className="flex shrink-0 flex-col gap-2.5"
        style={{ width: LAST_COLUMN }}
      >
        <h2 className="text-2xl leading-8 font-extrabold">Your Doodle</h2>
        {saveBtn}
        {choice("keep")}
        {choice("lobby")}
        {statusLine}
        {feedback}
      </div>
    </div>
  );
}
