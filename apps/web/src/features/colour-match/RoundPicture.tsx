"use client";

/**
 * #58 P12: Colour Match's page picture, a round on a loop with no words or names (the owner's pick from the mockup
 * rounds, exp/colour-match-live-mockups): the colour with a 3-2-1 countdown; then its space is blank while your colour
 * mixes with the three bars and the yellow bar drains (your partner's square shows "?"); your Lock in press; the
 * reveal with the hex codes, both scores counting up and +1 for the closer (you one round, your partner the next).
 * The bars stay (greyed out except while you mix) and start each round where they ended; only the squares fade
 * between rounds. Still for people who asked for less motion. Scored the game's own way (pretend rounds).
 */
import { colourScore, hex, hsbToRgb, type Hsb } from "@magnolia/shared";
import { useEffect, useRef, useState } from "react";

const css = (c: Hsb) => `rgb(${hsbToRgb(c).join(" ")})`;
const swatch = "rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]";
const PINK = "var(--color-pink)";
const BLUE = "var(--color-blue)";

/** A tiny seeded random (the same pretend rounds on the server and in the browser). */
function rng(seed: number) {
  let a = seed * 9301 + 49297;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Milliseconds since it started, every frame while it's on screen (#58 review L6: off screen it stops drawing). For
 * people who asked for less motion it stays at `still` (#58 review M1: a whole round, the reveal, not nothing).
 */
function useClock(still: number, el: React.RefObject<HTMLElement | null>) {
  const [t, setT] = useState(0);
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setReduced(true);
      return;
    }
    const start = performance.now();
    let f = 0;
    let shown = true;
    // (One clock for both ends: the frame's own timestamp can come from another clock, e.g. under a test's fake
    // one, and then the difference was huge.)
    const loop = () => {
      setT(Math.max(0, performance.now() - start));
      f = shown ? requestAnimationFrame(loop) : 0;
    };
    f = requestAnimationFrame(loop);
    const watch =
      typeof IntersectionObserver === "undefined" || !el.current
        ? null
        : new IntersectionObserver((entries) => {
            const now = entries.some((x) => x.isIntersecting);
            if (now === shown) return;
            shown = now;
            if (shown && !f) f = requestAnimationFrame(loop);
            if (!shown && f) {
              cancelAnimationFrame(f);
              f = 0;
            }
          });
    if (watch && el.current) watch.observe(el.current);
    return () => {
      cancelAnimationFrame(f);
      watch?.disconnect();
    };
  }, [el]);
  return reduced ? still : t;
}

const ease = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const mix = (a: Hsb, b: Hsb, k: number): Hsb => {
  const dh = ((b.h - a.h + 540) % 360) - 180;
  // (Fractions, not whole numbers: the thumbs glide instead of stepping.)
  return { h: (a.h + dh * k + 360) % 360, s: a.s + (b.s - a.s) * k, b: a.b + (b.b - a.b) * k };
};
const whole = (c: Hsb): Hsb => ({
  h: Math.round(c.h) % 360,
  s: Math.round(c.s),
  b: Math.round(c.b),
});

/** A pretend round: the colour, where each of you starts, and where you end up (near it, one of you nearer). */
function round(n: number) {
  const r = rng(n + 1);
  const colour: Hsb = {
    h: Math.floor(r() * 360),
    s: 50 + Math.floor(r() * 45),
    b: 60 + Math.floor(r() * 35),
  };
  const start = (): Hsb => ({
    h: Math.floor(r() * 360),
    s: 20 + Math.floor(r() * 70),
    b: 30 + Math.floor(r() * 65),
  });
  const near = (by: number): Hsb => ({
    h: (colour.h + (r() - 0.5) * by * 2 + 360) % 360,
    s: Math.min(100, Math.max(0, colour.s + (r() - 0.5) * by)),
    b: Math.min(100, Math.max(0, colour.b + (r() - 0.5) * by)),
  });
  const you = { from: start(), to: near(6 + r() * 14) };
  const partner = { from: start(), to: near(6 + r() * 14) };
  return { colour, you, partner };
}

/** The three bars as the game draws them (for show), each thumb in the colour. */
function Bars({ c, small = false }: { c: Hsb; small?: boolean }) {
  const bars: Array<[number, string]> = [
    [
      c.h / 359,
      `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 359].map((h) => css({ h, s: c.s, b: c.b })).join(",")})`,
    ],
    [c.s / 100, `linear-gradient(to right, ${css({ ...c, s: 0 })}, ${css({ ...c, s: 100 })})`],
    [c.b / 100, `linear-gradient(to right, ${css({ ...c, b: 0 })}, ${css({ ...c, b: 100 })})`],
  ];
  const thumb = small ? 16 : 24;
  return (
    <div className={`flex w-full flex-col ${small ? "gap-2" : "gap-3.5"}`}>
      {bars.map(([at, bg], i) => (
        <div
          key={i}
          data-testid="picture-bar"
          className={`relative w-full rounded-full ${small ? "h-5" : "h-8"}`}
          style={{ background: bg }}
        >
          <span
            className="absolute top-1/2 rounded-full border-white shadow-[0_0_0_1px_rgb(0_0_0/0.25),0_1px_4px_rgb(0_0_0/0.35)]"
            style={{
              width: thumb,
              height: thumb,
              borderWidth: small ? 2 : 3,
              left: `calc(${thumb / 2}px + ${at} * (100% - ${thumb}px))`,
              transform: "translate(-50%, -50%)",
              background: css(c),
            }}
          />
        </div>
      ))}
    </div>
  );
}

type Guess = { from: Hsb; to: Hsb };
interface LoopRound {
  r: ReturnType<typeof round>;
  g: { you: Guess; partner: Guess };
  scores: { you: number; partner: number };
}
const loopCache = new Map<number, LoopRound>();
/** The loop restarts its numbering every this many rounds (about 3 hours), so the work never builds up. */
const LOOP_ROUNDS = 1000;
/**
 * Round `n` of the loop. Worked out upwards from the last round already known (a plain loop, not a chain of calls:
 * a page that starts with a large clock asked for thousands at once and ran out of stack).
 */
function loopRound(at: number): LoopRound {
  const n = at % LOOP_ROUNDS;
  if (loopCache.has(n)) return loopCache.get(n)!;
  let k = 0;
  while (loopCache.has(k) && k < n) k++;
  for (; k <= n; k++) loopCache.set(k, loopRoundUncached(k));
  return loopCache.get(n)!;
}
function loopRoundUncached(n: number): LoopRound {
  const r = round(n);
  const a = colourScore(r.colour, whole(r.you.to));
  const b = colourScore(r.colour, whole(r.partner.to));
  const swap = a >= b !== (n % 2 === 0);
  const g = swap ? { you: r.partner, partner: r.you } : { you: r.you, partner: r.partner };
  // (Your bars start where you left them last round: they stay on screen, so they never jump.)
  // (Only ever asked for once the round before is known: see loopRound.)
  const from: Hsb = n === 0 ? g.you.from : loopCache.get(n - 1)!.g.you.to;
  return {
    r,
    g: { ...g, you: { from, to: g.you.to } },
    scores: swap ? { you: b, partner: a } : { you: a, partner: b },
  };
}

export function RoundPicture() {
  const timer = "count" as "count" | "bar";
  const SEE = 3000;
  const MIX = 3600;
  const LOCK = 500;
  const SHOW = 3400;
  const FADE = 450;
  const root = useRef<HTMLDivElement>(null);
  // (Less motion: the reveal, every colour shown.)
  const t = useClock(SEE + MIX + LOCK + 1200, root);
  const leg = SEE + MIX + LOCK + SHOW;
  const n = Math.floor(t / leg);
  const into = t - n * leg;
  const { r, g, scores } = loopRound(n);
  const seeing = into < SEE;
  const mixing = !seeing && into < SEE + MIX;
  const locking = !seeing && !mixing && into < SEE + MIX + LOCK;
  const showing = into >= SEE + MIX + LOCK;
  const k = seeing ? 0 : Math.min(1, (into - SEE) / (MIX - 300));
  // (Before you start mixing, your bars hold last round's colour.)
  const you = mix(g.you.from, g.you.to, ease(k));
  const youWin = scores.you >= scores.partner;
  const count = Math.min(1, Math.max(0, (into - SEE - MIX - LOCK) / 700));
  const counted = (v: number) => (v * (1 - (1 - count) ** 3)).toFixed(1);
  // The colour boxes fade out at the end of a round and in at the start of the next (a smooth loop); the bars
  // and the yellow bar stay.
  const fade = Math.min(1, into / FADE, (leg - into) / FADE);
  const box = `relative grid aspect-square w-full place-items-center ${swatch}`;
  const left = seeing ? 1 - into / SEE : mixing ? 1 - (into - SEE) / MIX : 0;
  return (
    <div
      ref={root}
      aria-hidden="true"
      data-testid="round-picture"
      className="mx-auto flex w-full max-w-md flex-col items-center gap-3 [container-type:inline-size]"
    >
      <div
        className="grid w-full grid-cols-[1fr_1.35fr_1fr] items-center gap-3"
        style={{ opacity: fade }}
      >
        <div className="flex flex-col items-center gap-2">
          <div
            data-testid="picture-square"
            className={`${box} ring-4 ring-pink ${locking ? "cm-stamp" : ""}`}
            style={{ background: seeing ? "var(--muted)" : css(you) }}
          >
            {showing && <Tag code={hex(whole(g.you.to))} />}
          </div>
          <Points show={showing} text={counted(scores.you)} won={youWin && count >= 1} ink={PINK} />
        </div>
        <div className="flex flex-col items-center gap-2">
          <div
            data-testid="picture-square"
            className={box}
            style={{
              background: seeing || showing ? css(r.colour) : "var(--muted)",
              transition: "background-color 350ms ease",
            }}
          >
            {showing && <Tag code={hex(r.colour)} centre />}
          </div>
          {/* The countdown right under the colour (8); the space kept otherwise. */}
          <span className="flex h-7 items-center text-2xl font-black tabular-nums">
            {seeing && timer === "count" ? Math.ceil(left * (SEE / 1000)) : ""}
          </span>
        </div>
        <div className="flex flex-col items-center gap-2">
          <div
            data-testid="picture-square"
            className={`${box} ring-4 ring-blue`}
            style={{ background: showing ? css(g.partner.to) : "var(--muted)" }}
          >
            {!showing && (
              <span
                className="font-black text-muted-foreground/60"
                style={{ fontSize: "min(3rem, 9cqw)" }}
              >
                ?
              </span>
            )}
            {showing && <Tag code={hex(whole(g.partner.to))} />}
          </div>
          <Points
            show={showing}
            text={counted(scores.partner)}
            won={!youWin && count >= 1}
            ink={BLUE}
          />
        </div>
      </div>
      {/* The yellow bar while you answer (and while you remember, 9) */}
      <div className="flex h-4 w-full items-center">
        <div
          className={`h-1.5 w-full overflow-hidden rounded-full bg-secondary transition-opacity duration-300 ${mixing || (seeing && timer === "bar") ? "opacity-100" : "opacity-0"}`}
        >
          <div className="h-full origin-left bg-primary" style={{ transform: `scaleX(${left})` }} />
        </div>
      </div>
      {/* Your bars: always there, greyed out except while you mix */}
      <div
        className="w-full transition-[opacity,filter] duration-300"
        style={{
          opacity: mixing || locking ? 1 : 0.35,
          filter: mixing || locking ? "none" : "grayscale(1)",
        }}
      >
        <Bars c={you} />
      </div>
    </div>
  );
}

function Tag({ code, centre = false }: { code: string; centre?: boolean }) {
  return (
    <span
      className={`absolute bottom-2 ${centre ? "left-1/2 -translate-x-1/2" : "left-2"} rounded-full bg-card px-2 py-0.5 font-mono text-[10px] font-bold text-foreground shadow-[0_0_0_2px_var(--border)]`}
    >
      {code}
    </span>
  );
}

function Points({
  show,
  text,
  won,
  ink,
}: {
  show: boolean;
  text: string;
  won: boolean;
  ink: string;
}) {
  return (
    <span
      className={`flex h-7 items-center gap-1.5 text-lg font-black tabular-nums ${show ? "" : "invisible"}`}
      style={{ color: ink }}
    >
      {text}
      {won && (
        <span className="cm-pop rounded-full bg-primary px-2 text-xs leading-5 text-primary-foreground">
          +1
        </span>
      )}
    </span>
  );
}
