"use client";
/* eslint-disable @next/next/no-img-element -- (a mockup: the last look shows a picture made on the page) */

// MOCKUP (exp/doodle-mockups), rounds 4 and 5: the last look. Everything starts at the same height as the cameras: the
// picture big on the left; a column on its right with the title, Save, Keep drawing (yellow) and Lobby
// (lilac), each needing both of you (pressed, it reads "Not yet", as in the other games; your partner's pick shows
// "Sam wants to keep drawing" with Not now and Agree, Agree on the right), and "How was your date?".
// On a phone: the picture, then the buttons. (Round 4: no start card; both come in to a blank White page.)
import { Download } from "lucide-react";
import { button } from "@/components/ui/styles";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { getBooth } from "@/lib/analytics";

export type EndChoice = "keep" | "lobby";

export function LastLook({
  src,
  phone,
  w,
  h,
  onSave,
  ask,
  onChoose,
  onNotNow,
  notYet,
  partner,
}: {
  src: string | null;
  phone: boolean;
  /** (The space it has: the picture is sized to it, as big as the buttons leave room for.) */
  w: number;
  h: number;
  onSave: () => void;
  ask: { me: EndChoice | null; partner: EndChoice | null };
  onChoose: (c: EndChoice) => void;
  /** (Turning down your partner's pick.) */
  onNotNow: () => void;
  /** A pressed Keep drawing: stays yellow or turns lilac (the panel's switch, as Finish). */
  notYet: "yellow" | "lilac";
  /** Your partner's name ("" if they haven't given one: then "your partner"). */
  partner: string;
}) {
  const Who = partner || "Your partner";
  const who = partner || "your partner";
  const COL = 224;
  const picW = phone ? Math.min(w, ((h - 250) * 4) / 3) : Math.min(w - COL - 20, (h * 4) / 3);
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
  // The owner's pattern: the wanted one (Keep drawing, as Again) yellow; Lobby lilac. Both need both of you.
  const choice = (c: EndChoice) => {
    const pressed = ask.me === c;
    const wanted = c === "keep";
    const style = wanted && !(pressed && notYet === "lilac") ? button.primary : button.secondary;
    return (
      <button
        key={c}
        type="button"
        aria-pressed={pressed}
        onClick={() => onChoose(c)}
        className={`${style} h-11 w-full justify-center`}
      >
        {pressed ? "Not yet" : wanted ? "Keep drawing" : "Lobby"}
      </button>
    );
  };
  const status =
    ask.me && ask.partner && ask.me !== ask.partner
      ? "You both need to pick the same one"
      : ask.me
        ? `Waiting for ${who}…`
        : ask.partner
          ? ask.partner === "lobby"
            ? `${Who} wants to go back to the lobby`
            : `${Who} wants to keep drawing`
          : null;
  const theirAsk = ask.partner && !ask.me ? ask.partner : null;
  const statusLine = (
    <div className="-my-1 flex min-h-5 flex-col gap-2">
      <p
        role="status"
        className={`text-sm ${theirAsk ? "font-semibold text-pink-ink" : "text-ink-soft"}`}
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
            onClick={() => onChoose(theirAsk)}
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
      <div className="flex flex-col gap-2.5" style={{ width: w }}>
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
    <div className="flex items-start gap-5">
      {img}
      <div data-last-column className="flex shrink-0 flex-col gap-2.5" style={{ width: COL }}>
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
