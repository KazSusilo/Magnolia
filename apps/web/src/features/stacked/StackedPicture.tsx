"use client";

// #73 (#68 P16): Stacked's page picture, carried over from the owner's mockup (exp/cube-count-mockups, CubesLobby.tsx's
// CubesPicture, rounds 6-9) with part 2's drawing (draw.tsx). One box that never changes size and never has an empty
// gap: 3, 2, 1 and the pile fill it; then the window eases up for the two counters; at the reveal the counters open up
// for the sums. Who's who is their colour (as Colour Match), no names. Silent; off screen it stops drawing; with less
// motion, a still reveal.
import { COLOURS, makePile, pileCount, STACKED_LEVELS } from "@magnolia/shared";
import { Box } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Palette } from "@/features/call/CallTiles";
import { CountNumber, CubePile, LockedMark, PENALTY_S, off, useCountUp } from "./draw";

// (The cameras' Blue and Pink, as in the mockup.)
const BLUE = COLOURS.find((c) => c.id === "blue")!;
const PINK = COLOURS.find((c) => c.id === "pink")!;

/** The mockup's loop, in tenths of a second (its clock ticks every 0.1 s): 15.6 s. */
const TICK_MS = 100;
const LOOP = 156;
/** First the last round clears (the counters fold away), then 3, 2, 1 (the owner, round 9: not before). */
const CLEAR = 6;
/** 3, 2, 1: 0.7 s each. */
const BEAT = 7;
const GO = CLEAR + 3 * BEAT;
/** The pile: 2.2 s; then counting to 8.7 s; then the reveal to 15.6 s. */
const GONE = GO + 22;
const REVEAL = 87;
/** With less motion: the first loop's reveal, still, all added up. */
const STILL_AT = 150;
/** The mockup's piles: Easy round 2's rule, a different seed each loop (5 piles in turn). */
const PILE_RULE = STACKED_LEVELS.easy[1]!;

/**
 * The picture's clock, in ticks: it runs while on screen (off screen it stops drawing, and carries on from where it
 * was); with less motion, the still reveal.
 */
function useTicks(el: React.RefObject<HTMLElement | null>): { t: number; still: boolean } {
  const [t, setT] = useState(0);
  const [still, setStill] = useState(false);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStill(true);
      return;
    }
    if (typeof IntersectionObserver === "undefined" || !el.current) return;
    const watch = new IntersectionObserver((entries) =>
      setShown(entries.some((x) => x.isIntersecting)),
    );
    watch.observe(el.current);
    return () => watch.disconnect();
  }, [el]);
  // (A hidden tab is off screen too: review.)
  const [tabShown, setTabShown] = useState(true);
  useEffect(() => {
    const seen = () => setTabShown(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", seen);
    return () => document.removeEventListener("visibilitychange", seen);
  }, []);
  useEffect(() => {
    if (still || !shown || !tabShown) return;
    const id = setInterval(() => setT((x) => x + 1), TICK_MS);
    return () => clearInterval(id);
  }, [still, shown, tabShown]);
  return still ? { t: STILL_AT, still } : { t, still };
}

type Plan = { v: number; locked: boolean; ms: number; target: number };

export function StackedPicture() {
  const el = useRef<HTMLDivElement>(null);
  const { t, still } = useTicks(el);
  const k = t % LOOP;
  const loop = Math.floor(t / LOOP);
  const pile = useMemo(() => makePile(7 + (loop % 5), PILE_RULE), [loop]);
  const c = pileCount(pile);
  const phase =
    k < CLEAR ? "clear" : k < GO ? "ready" : k < GONE ? "show" : k < REVEAL ? "count" : "reveal";
  // Even loops you're perfect and your partner's one short; odd loops you go two over and they're perfect.
  const youWin = loop % 2 === 0;
  const plan = (target: number, from: number, rate: number): Plan => {
    const lockAt = Math.ceil(from + target * rate + 3);
    return {
      v: k < GONE ? 0 : Math.min(target, Math.floor(Math.max(0, k - from) / rate)),
      locked: k >= lockAt,
      ms: (lockAt - GONE) * 100,
      target,
    };
  };
  const you = youWin ? plan(c, GONE + 3, 2) : plan(c + 2, GONE + 3, 1.8);
  const them = youWin ? plan(c - 1, GONE + 5, 2.4) : plan(c, GONE + 5, 2.6);
  const total = (p: Plan) => p.ms / 1000 + PENALTY_S * Math.abs(p.target - c);
  const revealed = phase === "reveal";
  // (Less motion: nothing eases open as it lands on the still reveal; the fidelity review.)
  const ease = still ? "" : "transition-[grid-template-rows] duration-500 ease-out";
  const counting = phase === "count" || revealed;
  const card = (who: "you" | "partner", col: Palette & { id: string }, p: Plan, won: boolean) => (
    <PictureTally
      key={`${col.id}-${loop}`}
      who={who}
      colour={col}
      value={p.v}
      ms={p.ms}
      count={c}
      revealed={revealed}
      won={won}
      locked={p.locked}
      start={600}
      still={still}
    />
  );
  return (
    <div
      ref={el}
      data-testid="stacked-picture"
      data-phase={phase}
      data-loop={loop}
      aria-hidden
      className="cc-lilac flex h-[28rem] flex-col rounded-[28px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_6px_0_var(--edge)]"
    >
      <div className="cc-win-lilac relative min-h-0 flex-1 overflow-hidden rounded-[20px]">
        {phase === "clear" ? null : phase === "ready" ? (
          <div className="absolute inset-0 grid place-items-center">
            <span
              key={Math.floor((k - CLEAR) / BEAT)}
              data-testid="picture-321"
              className="cs-pop text-8xl leading-none font-black tabular-nums"
            >
              {3 - Math.floor((k - CLEAR) / BEAT)}
            </span>
          </div>
        ) : phase !== "count" ? (
          <div
            key={`${loop}-${phase}`}
            className={`absolute inset-[5%] ${phase === "show" ? "cc-flash-p" : "cc-enter"}`}
          >
            <CubePile pile={pile} height={3} still={still} />
          </div>
        ) : (
          <div className="cc-enter absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">
            How many cubes?
          </div>
        )}
        {revealed && (
          // The count in the window's top-left corner, where the floor's diamond leaves room (never on the pile).
          <p
            className="cc-pop absolute top-3 left-3 flex items-center gap-1 rounded-full bg-card px-2.5 py-0.5"
            style={still ? { animationDelay: "-60000ms" } : undefined}
          >
            <span data-testid="picture-count" className="text-xl font-black tabular-nums">
              {c}
            </span>
            <Box aria-label="cubes" className="size-4 text-ink-soft" strokeWidth={2.5} />
          </p>
        )}
      </div>
      {/* The counters: folded away while the cubes show, then they open below. */}
      <div className={`grid ${ease} ${counting ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <div className="min-h-0 overflow-hidden">
          <div className="grid grid-cols-2 gap-3 px-1 pt-3 pb-1.5">
            {card("you", BLUE, you, total(you) <= total(them))}
            {card("partner", PINK, them, total(them) < total(you))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * A person's card in the picture (the mockup's Tally, compact, its rows folded away until the reveal): no name, the
 * card's outline in their colour says who it is (as Colour Match); while counting, their number (it bounces in) and,
 * once they lock in, the corner padlock (gone at the reveal); at the reveal the round adds up as you watch: ± off,
 * their time, + 5 s × off, = the penalty, then the total; the round's winner glows (no words). `still`: everything
 * shown at once, nothing moving (less motion).
 */
function PictureTally({
  who,
  colour,
  value,
  count,
  revealed,
  ms = 0,
  won = false,
  locked = false,
  start = 0,
  still = false,
}: {
  who: "you" | "partner";
  colour: Palette;
  value: number;
  count: number;
  revealed: boolean;
  ms?: number;
  won?: boolean;
  locked?: boolean;
  start?: number;
  still?: boolean;
}) {
  const miss = Math.abs(value - count);
  const time = ms / 1000;
  // (Still: every step long done, so nothing pops in.)
  const begin = still ? -60_000 : start;
  const at = (k: number) => ({ animationDelay: `${begin + k}ms` });
  // Each step a beat after the last: ±, the time, + 5 s, × how far off, = the penalty, then the total.
  const totalAt = miss ? 2350 : 1100;
  const doneAt = totalAt + (miss ? 800 : 300);
  const counted = useCountUp(time, time + miss * PENALTY_S, start + totalAt, miss ? 700 : 1);
  const total = still ? time + miss * PENALTY_S : counted;
  const show = revealed ? "" : "invisible";
  return (
    <div
      data-testid="picture-sum"
      data-who={who}
      className="relative flex flex-col items-center gap-1 rounded-[22px] bg-card p-2.5"
      style={{ boxShadow: `0 0 0 2.5px ${colour.colour}, 0 4px 0 var(--edge)` }}
    >
      {revealed && won && (
        <span
          data-testid="glow"
          className="cc-glow-in pointer-events-none absolute inset-0 rounded-[22px]"
          style={{ ...at(doneAt), ["--g" as string]: colour.colour }}
        />
      )}
      {locked && !revealed && (
        <LockedMark colour={colour} small className="absolute top-1.5 right-1.5" />
      )}
      <span>
        <CountNumber value={value} className="text-3xl leading-none font-black tabular-nums" />
      </span>
      <div
        className={`grid w-full ${still ? "" : "transition-[grid-template-rows] duration-500 ease-out"} ${revealed ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="flex min-h-0 flex-col items-center gap-1 overflow-hidden">
          <span className={show}>
            {revealed ? (
              <span
                data-testid="off"
                className={`cc-pop inline-block rounded-full px-2 text-sm font-black tabular-nums ${miss ? "bg-pink-tint text-pink-ink" : "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300"}`}
                style={at(300)}
              >
                {off(value, count)}
              </span>
            ) : (
              <span className="px-2 text-base">0</span>
            )}
          </span>
          <div
            className={`${show} mt-0.5 flex h-5 flex-nowrap items-center justify-center gap-1 text-xs font-bold whitespace-nowrap tabular-nums`}
          >
            {revealed && (
              <>
                <span data-testid="time" className="cc-pop text-ink-soft" style={at(700)}>
                  {time.toFixed(1)} s
                </span>
                {miss > 0 && (
                  <>
                    <span className="cc-pop text-ink-soft" style={at(1050)}>
                      +
                    </span>
                    <span
                      className="cc-pop rounded-full bg-pink-tint px-1.5 text-pink-ink"
                      style={at(1050)}
                    >
                      {PENALTY_S} s
                    </span>
                    <span className="cc-pop text-pink-ink" style={at(1450)}>
                      × {miss}
                    </span>
                    <span
                      data-testid="equals"
                      className="cc-pop font-black text-pink-ink"
                      style={at(1850)}
                    >
                      = {miss * PENALTY_S} s
                    </span>
                  </>
                )}
              </>
            )}
          </div>
          <span
            className={`${show} mt-0.5 w-full border-t-2 border-dashed border-ink-soft/20 pt-1 text-center text-xl font-black tabular-nums`}
          >
            {revealed ? (
              <span data-testid="total" className="cc-pop inline-block" style={at(totalAt)}>
                {total.toFixed(1)} s
              </span>
            ) : (
              "0"
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
