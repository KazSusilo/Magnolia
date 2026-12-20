"use client";
/* eslint-disable react-hooks/refs, react-hooks/set-state-in-effect -- (a mockup: the panel's jumps set state directly) */

// MOCKUP (exp/cube-count-mockups), round 5: Stacked as you'd have it in a room (Dialed In's frame: the glass bar, your
// camera on the left and your partner's on the right, the game in the middle), against a pretend partner ("Partner": the real game shows their name).
// Settings (the difficulty, both agree, Ready) → 10 rounds (3, 2, 1; the pile on its own; then count with −1 / +1
// and lock in; both locked, the reveal; both press Next) → who won: the lowest total time, 5 s added for each cube
// off.
import { Box, Lock, LogOut, Mic, Minus, Moon, Plus, Trophy, Video } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { button, panel } from "@/components/ui/styles";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { ReadyBox } from "@/features/photobooth/LayoutStep";
import { ThemeToggle } from "@/features/theme/theme";
import {
  BLUE,
  CountNumber,
  CubePile,
  Kbd,
  LockedMark,
  lockedFrame,
  off,
  partnerAnswer,
  PENALTY_S,
  PINK,
  Tally,
  roundSeconds,
  STYLE,
  useHold,
  type Answer,
  type Colour,
  type LockLook,
  type SumLook,
  type TickLook,
} from "./draw";
import { HINT, JUMP_EVENT, LEVEL_LINES, NAME, useLine, usePaint, useWindowPaint } from "./panel";
import { LEVELS, makePile, type Difficulty, type Pile, type Round } from "./piles";

const PARTNER = "Partner";
/** The flying pile is 62% of the window wide: fully off the left, to fully off the right (100 / 0.62). */
const FLY_W = 0.62;
const LEVEL_NAME: Record<Difficulty, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };
/** One scale all game: the level's tallest stack (the floor is always 5 × 5). */
const heightOf = (rounds: Round[]) =>
  Math.max(...rounds.map((r) => r.maxHeight ?? r.pattern!.layers));
const secs = (s: number) => `${s.toFixed(1)} s`;

type Screen = "settings" | "ready" | "show" | "count" | "reveal" | "won";
type Ready = { host: boolean; guest: boolean };
const NOBODY: Ready = { host: false, guest: false };

export function CubesGame() {
  // Locked in (round 7): just the padlock, no glow; the full-size cards; which round at the top of the countdown box.
  const lockLook: LockLook = "click";
  const tickLook: TickLook = "bounce"; // (locked in, round 6)
  const sumLook: SumLook = "fixed";
  // Locked in on the camera's bottom edge (round 9: a pattern to reuse, e.g. for ready).
  const where: LockWhere = "edge";
  const revealAt = useRef(0);
  const paint = usePaint();
  const [screen, setScreen] = useState<Screen>("settings");
  const [mineLevel, setMineLevel] = useState<Difficulty>("normal");
  const [theirLevel, setTheirLevel] = useState<Difficulty>("normal");
  const [ready, setReady] = useState<Ready>(NOBODY);
  const [seed, setSeed] = useState(4242);
  const [i, setI] = useState(0);
  const [mine, setMine] = useState<Answer[]>([]);
  const [partnerIn, setPartnerIn] = useState(false);
  const [value, setValue] = useState(0);
  const [left, setLeft] = useState(3);
  // (A jump can play one chosen round: the Normal round that appears, flies or flashes.)
  const [only, setOnly] = useState<Round | null>(null);
  // (And a jump can set the partner's answer, to show them closer.)
  const [theirs, setTheirs] = useState<Answer | null>(null);
  // Between rounds: what's on screen slides away first (the owner, round 5: "you kind of just cut").
  const [leaving, setLeaving] = useState(false);
  const cue = useRef(0);
  const rounds = LEVELS[mineLevel];
  const round = only ?? rounds[i]!;
  const height = heightOf(rounds);
  const pile = useMemo(() => makePile(seed + i, round), [seed, i, round]);
  const partner = useMemo(
    () => theirs ?? partnerAnswer(seed + i, pile.count, i),
    [theirs, seed, i, pile.count],
  );
  const youIn = mine.length > i;
  const canCount = screen === "count" && !youIn;
  // (A jumped-to round is never the last: it has Next, back to the settings.)
  const last = !only && i + 1 >= rounds.length;

  // The pretend partner: follows your difficulty after a moment; presses Ready (or Next) a moment after you.
  useEffect(() => {
    if (screen !== "settings" || mineLevel === theirLevel) return;
    const id = setTimeout(() => setTheirLevel(mineLevel), 1600);
    return () => clearTimeout(id);
  }, [screen, mineLevel, theirLevel]);
  useEffect(() => {
    if ((screen !== "settings" && screen !== "reveal") || !ready.host || ready.guest) return;
    const id = setTimeout(
      () => setReady((r) => ({ ...r, guest: true })),
      screen === "reveal" ? 3800 : 900,
    );
    return () => clearTimeout(id);
  }, [screen, ready]);

  const begin = useCallback((at: number) => {
    setI(at);
    setPartnerIn(false);
    setValue(0);
    setLeft(3);
    setReady(NOBODY);
    setScreen("ready");
  }, []);
  const gone = useCallback(() => {
    cue.current = performance.now();
    setScreen((s) => (s === "show" ? "count" : s));
  }, []);
  const next = useCallback(() => {
    setLeaving(true);
    setTimeout(() => {
      setLeaving(false);
      setReady(NOBODY);
      setTheirs(null);
      if (only) return (setOnly(null), setScreen("settings"));
      if (i + 1 >= rounds.length) return setScreen("won");
      begin(i + 1);
    }, 320);
  }, [only, i, rounds.length, begin]);

  // The last round's reveal: who won once both sums are done (about 3 s), and a moment to see them.
  useEffect(() => {
    if (screen !== "reveal" || !last || leaving) return;
    const id = setTimeout(next, 6500);
    return () => clearTimeout(id);
  }, [screen, last, leaving, next]);
  useEffect(() => {
    if (ready.host && ready.guest) {
      if (screen === "settings") {
        // A new game each time: new piles from a new random number (the same number on both screens).
        const id = setTimeout(
          () => (setSeed(Math.floor(Math.random() * 1e9)), setMine([]), begin(0)),
          500,
        );
        return () => clearTimeout(id);
      }
      if (screen === "reveal") {
        const id = setTimeout(next, 400);
        return () => clearTimeout(id);
      }
    }
    if (screen === "ready") {
      if (left === 0) return setScreen("show");
      const id = setTimeout(() => setLeft((l) => l - 1), 1000);
      return () => clearTimeout(id);
    }
    // Appear: gone after its time. Fly: gone once it's fully out of the window (its animation's end; this is the
    // backstop).
    if (screen === "show") {
      const id = setTimeout(gone, round.ms + (round.show === "fly" ? 250 : 0));
      return () => clearTimeout(id);
    }
    if (screen === "count") {
      if (!partnerIn) {
        const id = setTimeout(
          () => setPartnerIn(true),
          Math.max(0, partner.ms - (performance.now() - cue.current)),
        );
        return () => clearTimeout(id);
      }
      if (youIn) {
        const id = setTimeout(() => setScreen("reveal"), 800);
        return () => clearTimeout(id);
      }
    }
  }, [screen, ready, left, round, gone, partnerIn, partner.ms, youIn, next, begin]);

  const step = useCallback((d: number) => setValue((v) => Math.max(0, Math.min(99, v + d))), []);
  const lock = useCallback(() => {
    if (!canCount) return;
    setMine((m) => [...m.slice(0, i), { value, ms: Math.round(performance.now() - cue.current) }]);
  }, [canCount, value, i]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      // Space at the reveal is Next too (the owner: your hands stay on F, J and Space). Not shown anywhere; not
      // while Space is still held from locking in, nor in the reveal's first moment.
      if (screen === "reveal" && k === " ") {
        e.preventDefault();
        // Again takes it back ("Not yet"), as clicking it does: not shown (the owner, round 9).
        if (!e.repeat && !last && performance.now() - revealAt.current > 600)
          setReady((x) => ({ ...x, host: !x.host }));
        return;
      }
      if (screen !== "count" && screen !== "show") return;
      if (k === " ") e.preventDefault();
      if (!canCount) return;
      if (k === "f") step(-1);
      else if (k === "j") step(1);
      else if (k === " ") lock();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, canCount, step, lock, last]);
  useEffect(() => {
    if (screen === "reveal") revealAt.current = performance.now();
  }, [screen]);
  const minus = useHold(() => step(-1), canCount);
  const plus = useHold(() => step(1), canCount);

  // The panel's jumps.
  const jump = useRef<(to: string) => void>(() => {});
  jump.current = (to) => {
    const normal = LEVELS.normal;
    setOnly(null);
    setTheirs(null);
    setLeaving(false);
    setReady(NOBODY);
    if (to === "settings") return (setMine([]), setScreen("settings"));
    if (to === "won" || to === "lost") {
      setMine(
        LEVELS[mineLevel].map((r, k) => {
          const c = makePile(seed + k, r).count;
          const v =
            to === "won" ? (k === 6 ? c + 1 : c) : k % 3 === 1 ? c - 1 : k === 5 ? c + 2 : c;
          return { value: v, ms: (to === "won" ? 1500 : 4600) + ((k * 731) % 2200) };
        }),
      );
      return setScreen("won");
    }
    const at = normal.findIndex((r) =>
      to === "fly"
        ? r.show === "fly"
        : to === "pattern"
          ? !!r.pattern
          : r.show === "appear" && !r.pattern && r.size === 4,
    );
    setMineLevel("normal");
    setTheirLevel("normal");
    setOnly(normal[at]!);
    setMine([]);
    setI(0);
    setPartnerIn(false);
    setValue(0);
    if (to === "ready") return (setLeft(3), setScreen("ready"));
    if (to === "appear" || to === "fly" || to === "pattern") return (setLeft(0), setScreen("show"));
    cue.current = performance.now();
    if (to === "count") return setScreen("count");
    const c = makePile(seed, normal[at]!).count;
    if (to === "locked")
      return (setValue(c - 1), setMine([{ value: c - 1, ms: 3400 }]), setScreen("count"));
    // A reveal each way (the owner: "show both people winning and losing"), on round 1's small pile.
    const first = normal[0]!;
    const n = makePile(seed, first).count;
    setOnly(first);
    setPartnerIn(true);
    if (to === "reveal")
      return (
        setMine([{ value: n, ms: 3400 }]),
        setTheirs({ value: n + 2, ms: 2600 }),
        setScreen("reveal")
      );
    if (to === "reveal2")
      return (
        setMine([{ value: n - 1, ms: 3100 }]),
        setTheirs({ value: n, ms: 4200 }),
        setScreen("reveal")
      );
  };
  useEffect(() => {
    const on = (e: Event) => jump.current((e as CustomEvent<string>).detail);
    window.addEventListener(JUMP_EVENT, on);
    const first = sessionStorage.getItem("mockup:cc:jump");
    if (first) {
      sessionStorage.removeItem("mockup:cc:jump");
      jump.current(first);
    }
    return () => window.removeEventListener(JUMP_EVENT, on);
  }, []);

  const you = mine[i];
  const revealing = screen === "reveal" && !!you;
  const shownRounds = only ? [round] : rounds;
  const same = true; // the cubes show in the counting window, controls hidden (locked in, round 6)
  const yourTotal = you ? roundSeconds(you, pile.count) : 0;
  const theirTotal = roundSeconds(partner, pile.count);
  // The padlock is for counting; at the reveal the sums take over (the owner, round 7).
  const lockedNow = screen === "count";
  const middle =
    screen === "settings" ? (
      <Settings
        mine={mineLevel}
        theirs={theirLevel}
        onPick={setMineLevel}
        ready={ready}
        onReady={(r) => setReady((x) => ({ ...x, host: r }))}
      />
    ) : screen === "ready" ? (
      <div className="flex flex-col items-center gap-3">
        {/* Which round: the glass bar shows it (as the other games); or also at the top of this box (the panel). */}
        <div className="relative grid aspect-square w-full place-items-center rounded-[22px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]">
          {
            <span className="absolute top-5 rounded-full bg-secondary px-3 py-1 text-sm font-bold text-ink-soft tabular-nums">
              Round {only ? 1 : i + 1} of {only ? 1 : rounds.length}
            </span>
          }
          <span key={left} className="cs-pop text-[9rem] leading-none font-black tabular-nums">
            {Math.max(1, left)}
          </span>
        </div>
        <h2 className="font-bold">Get ready to count</h2>
      </div>
    ) : screen === "show" && !same ? (
      // The pile on its own (the owner): no counting yet, just the window, as big as the countdown's.
      <Window
        square
        height={height}
        round={round}
        pile={pile}
        screen={screen}
        youIn={youIn}
        partnerIn={partnerIn}
        onGone={gone}
        i={i}
      />
    ) : screen === "won" ? (
      <Won
        rounds={shownRounds}
        seed={seed}
        mine={mine}
        // Again goes back to the settings (the owner, round 8): pick the difficulty again, both press Ready.
        onAgain={() => (setMine([]), setReady(NOBODY), setScreen("settings"))}
        onLobby={() => setScreen("settings")}
      />
    ) : (
      <section className={`${panel} flex flex-col items-center gap-4 p-5`}>
        {screen === "reveal" && (
          // The count on its own, over the window (never on the pile).
          <p className="cc-pop -mb-1 flex items-baseline gap-2 text-center">
            <span className="text-4xl font-black tabular-nums">{pile.count}</span>
            <span className="text-lg font-bold text-ink-soft">cubes</span>
          </p>
        )}
        <Window
          height={height}
          round={round}
          pile={pile}
          screen={screen}
          youIn={youIn}
          partnerIn={partnerIn}
          onGone={gone}
          i={i}
        />
        {screen === "show" ? (
          // The cubes show in the same window as counting; the controls are there but not seen (the owner, round 5).
          <div className="invisible w-full max-w-md" aria-hidden>
            <Counter
              value={0}
              canCount={false}
              youIn={false}
              partnerIn={false}
              minus={minus}
              plus={plus}
              onLock={lock}
              lockLook={lockLook}
              tickLook={tickLook}
            />
          </div>
        ) : screen === "reveal" && last ? (
          // The last round (as the other games): no button; who won comes up after the sums.
          <p className="flex h-12 items-center text-sm font-bold text-ink-soft">
            That was the last round
          </p>
        ) : screen === "reveal" ? (
          <ReadyBox
            you="host"
            ready={ready}
            partnerName={PARTNER}
            // Space works here too, and says so (the owner, round 8), as Lock in does.
            label={
              (
                <>
                  Next <Kbd>Space</Kbd>
                </>
              ) as unknown as string
            }
            pressedLabel="Not yet"
            onReady={(r) => setReady((x) => ({ ...x, host: r }))}
            buttonClass="w-full max-w-md"
          />
        ) : (
          <Counter
            value={you ? you.value : value}
            canCount={canCount}
            youIn={youIn}
            partnerIn={partnerIn}
            minus={minus}
            plus={plus}
            onLock={lock}
            lockLook={lockLook}
            tickLook={tickLook}
          />
        )}
      </section>
    );

  return (
    <div
      className={`${paint} relative mx-auto flex min-h-dvh max-w-[90rem] flex-1 flex-col px-4 pt-3 pb-24 sm:px-8`}
    >
      <style>{STYLE}</style>
      <header className="glass-bar sticky top-3 z-40 -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-[28px] px-3 py-3 sm:-mx-5 sm:px-6 sm:py-3.5 lg:grid lg:grid-cols-[auto_1fr_auto]">
        <span className="pt-0.5 pb-1 font-hand text-[28px] leading-none font-bold sm:text-[34px]">
          Magnolia
        </span>
        <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
          <Bar screen={screen} i={only ? 0 : i} rows={rowsOf(shownRounds, seed, mine, theirs)} />
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2.5 lg:justify-self-end">
          <span className="inline-flex h-10 items-center gap-1.5 px-2 text-sm font-bold text-muted-foreground">
            <LogOut aria-hidden className="size-4" /> Leave
          </span>
          <span className="rounded-full bg-secondary px-3 py-2 font-legible text-sm font-bold">
            MAG-NOLI
          </span>
          <ThemeToggle />
        </div>
      </header>
      <main className="mt-6 grid w-full items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="order-2 flex flex-col gap-3 lg:order-1">
          <Camera
            who="You"
            colour={BLUE}
            locked={lockedNow && youIn}
            where={where}
            time="9:41 pm"
          />
          {revealing && (
            <Tally
              who="You"
              colour={BLUE}
              value={you!.value}
              ms={you!.ms}
              count={pile.count}
              revealed
              won={yourTotal <= theirTotal}
              sum={sumLook}
              tick={tickLook}
              start={500}
            />
          )}
        </div>
        <div
          key={same && (screen === "show" || screen === "count") ? `round-${i}` : `${screen}-${i}`}
          className={`${leaving ? "cc-leave" : "cc-enter"} order-1 lg:order-2`}
        >
          {middle}
        </div>
        <div className="order-3 flex flex-col gap-3">
          <Camera
            who={PARTNER}
            colour={PINK}
            locked={lockedNow && partnerIn}
            where={where}
            time="2:41 pm"
          />
          {revealing && (
            <Tally
              who={PARTNER}
              colour={PINK}
              value={partner.value}
              ms={partner.ms}
              count={pile.count}
              revealed
              won={theirTotal < yourTotal}
              sum={sumLook}
              tick={tickLook}
              start={500}
            />
          )}
        </div>
      </main>
    </div>
  );
}

function rowsOf(rounds: Round[], seed: number, mine: Answer[], theirs: Answer | null = null) {
  return rounds.map((r, k) => {
    const pile = makePile(seed + k, r);
    return { pile, you: mine[k], partner: theirs ?? partnerAnswer(seed + k, pile.count, k) };
  });
}

/** The bar's middle: the name at the settings; then a pill per round (all 10: a set number), a dot for whoever was
 * quicker in it (penalties included). */
function Bar({ screen, i, rows }: { screen: Screen; i: number; rows: ReturnType<typeof rowsOf> }) {
  if (screen === "settings")
    return (
      <span className="rounded-full bg-foreground px-3 py-1 text-sm font-extrabold text-background">
        {NAME}
      </span>
    );
  return (
    <ol aria-label="Rounds" className="flex flex-wrap items-center justify-center gap-1.5 text-sm">
      {rows.map((r, k) => {
        const done = !!r.you && (k < i || screen === "reveal" || screen === "won");
        const now = k === i && screen !== "won";
        const yours = done ? roundSeconds(r.you!, r.pile.count) : 0;
        const theirs = done ? roundSeconds(r.partner, r.pile.count) : 0;
        return (
          <li
            key={k}
            className={`flex h-7 min-w-7 items-center justify-center gap-1 rounded-full px-2 ${now ? "bg-foreground font-extrabold text-background" : "bg-secondary text-muted-foreground"}`}
          >
            <span className={done ? "opacity-60" : ""}>{k + 1}</span>
            {done && <Dot colour={yours <= theirs ? BLUE.colour : PINK.colour} />}
          </li>
        );
      })}
    </ol>
  );
}

const Dot = ({ colour }: { colour: string }) => (
  <span className="size-3 shrink-0 rounded-full ring-2 ring-card" style={{ background: colour }} />
);

type LockWhere = "under" | "edge" | "top" | "name" | "middle";

/**
 * A camera, with what the real call tiles already have in their corners (round 8: so the padlock's spots can be judged):
 * the local time top right, the name tag and its signal bars bottom left, the buttons bottom right. Locked in shows where
 * the panel says.
 */
function Camera({
  who,
  colour,
  locked,
  where,
  time,
}: {
  who: string;
  colour: Colour;
  locked: boolean;
  where: LockWhere;
  time: string;
}) {
  const chip = (
    <span
      className="cc-pop inline-flex h-8 items-center gap-1.5 rounded-full bg-card px-1 pr-3 text-sm font-bold shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
      style={{ color: colour.ink }}
    >
      <LockedMark colour={colour} tiny className="" />
      Locked in
    </span>
  );
  return (
    <div className="flex flex-col gap-3">
      <figure
        className="halo relative aspect-[3/4] rounded-[22px] bg-card"
        style={{ "--person-color": colour.colour } as CSSProperties}
      >
        <div
          className="absolute inset-0 grid place-items-center overflow-hidden rounded-[20px]"
          style={{
            background: `linear-gradient(160deg, color-mix(in oklch, ${colour.colour} 30%, var(--muted)), var(--muted))`,
          }}
        >
          <span className="text-6xl font-black text-foreground/25">{who}</span>
        </div>
        {/* The real tile's things (placeholders). */}
        <span className="absolute top-2.5 right-2.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-black/60 px-3 text-xs font-bold text-white tabular-nums backdrop-blur-md">
          <Moon aria-hidden className="size-3.5 opacity-80" />
          {time}
        </span>
        <span className="absolute right-2.5 bottom-2.5 flex gap-1.5">
          {[Mic, Video].map((Icon, k) => (
            <span
              key={k}
              className="grid size-9 place-items-center rounded-full bg-black/60 text-white"
            >
              <Icon aria-hidden className="size-4" />
            </span>
          ))}
        </span>
        {locked && where === "top" && (
          <span className="absolute top-2.5 left-1/2 -translate-x-1/2">
            <LockedMark colour={colour} className="" />
          </span>
        )}
        {locked && where === "edge" && (
          <span className="absolute bottom-0 left-1/2 z-10 -translate-x-1/2 translate-y-1/2">
            {chip}
          </span>
        )}
        <figcaption className="absolute bottom-2.5 left-2.5 inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--on-video)] px-3 text-sm font-bold text-[var(--on-video-foreground)]">
          <span className="size-2.5 rounded-full" style={{ background: colour.colour }} />
          {who}
          <span aria-hidden className="ml-0.5 flex items-end gap-0.5">
            {[5, 8, 11].map((hh) => (
              <span key={hh} className="w-1 rounded-sm bg-current" style={{ height: hh }} />
            ))}
          </span>
          {locked && where === "name" && (
            <LockedMark colour={colour} tiny className="-mr-2 ml-0.5" />
          )}
        </figcaption>
      </figure>
      {locked && where === "under" && <div className="flex justify-center">{chip}</div>}
    </div>
  );
}

function Settings({
  mine,
  theirs,
  onPick,
  ready,
  onReady,
}: {
  mine: Difficulty;
  theirs: Difficulty;
  onPick: (d: Difficulty) => void;
  ready: Ready;
  onReady: (r: boolean) => void;
}) {
  const about = useLine("about");
  const lines: Record<Difficulty, string> = LEVEL_LINES;
  const agree = mine === theirs;
  const key = (k: string, icon: ReactNode, what: string) => (
    <div className="flex flex-col items-center gap-1.5 rounded-2xl bg-card px-2 py-3 shadow-[0_0_0_2px_var(--border)]">
      <span className="flex items-center gap-1.5">
        <span className="grid size-7 place-items-center rounded-full bg-secondary">{icon}</span>
        <Kbd big>{k}</Kbd>
      </span>
      <span className="text-xs font-bold">{what}</span>
    </div>
  );
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h1 className="text-2xl font-extrabold">{NAME}</h1>
      <p className="max-w-sm text-center text-sm text-ink-soft">{about}</p>
      <div role="group" aria-label="Difficulty" className="flex flex-col items-center gap-2">
        <p className="text-sm font-bold text-ink-soft">Difficulty</p>
        <div className="flex gap-1.5">
          {(["easy", "normal", "hard"] as const).map((d) => {
            const m = d === mine;
            const t = d === theirs;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={m}
                onClick={() => !m && onPick(d)}
                data-mine={m || undefined}
                data-theirs={t || undefined}
                className={`press pick-pill relative rounded-2xl bg-card px-4 py-2.5 text-sm font-bold ${m ? "text-foreground" : "text-ink-soft hover:bg-secondary"}`}
              >
                {LEVEL_NAME[d]}
                {(m || t) && (
                  <span aria-hidden className="absolute top-0 right-0 flex -space-x-1">
                    {m && <Dot colour={BLUE.colour} />}
                    {t && <Dot colour={PINK.colour} />}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {/* Your pick's line (the owner, round 8: casual, not what changes); while you differ, your partner's wish
            in its place (one row, no gap). */}
        <div className="flex h-6 items-center">
          {agree ? (
            <p key={mine} className="cc-rise text-xs font-bold text-ink-soft">
              {lines[mine]}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => onPick(theirs)}
              className="cc-pop rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap hover:underline"
              style={{ background: PINK.tint, color: PINK.ink }}
            >
              {PARTNER} wants {LEVEL_NAME[theirs]}
            </button>
          )}
        </div>
      </div>
      {/* How to play (as Dialed In's sound check box): the keys as three tiles (the line above says the rest). */}
      <div className="flex w-full max-w-md flex-col gap-3 rounded-2xl bg-secondary p-4">
        <p className="text-center text-sm font-bold text-ink-soft">How to play</p>
        <div className="grid grid-cols-3 gap-2">
          {key("F", <Minus className="size-4" strokeWidth={3} />, "Count down")}
          {key("J", <Plus className="size-4" strokeWidth={3} />, "Count up")}
          {key("Space", <Lock className="size-3.5" strokeWidth={3} />, "Lock in")}
        </div>
        <p className="text-center text-xs font-bold text-ink-soft">{HINT}</p>
      </div>
      <ReadyBox
        you="host"
        ready={ready}
        partnerName={PARTNER}
        onReady={onReady}
        disabled={!agree}
        buttonClass="w-full max-w-md"
        note={!agree ? "Pick the same difficulty to start" : undefined}
      />
    </section>
  );
}

/** The window the pile shows in; the pile is drawn at one scale all game. */
function Window({
  square = false,
  height,
  round,
  pile,
  screen,
  youIn,
  partnerIn,
  onGone,
  i,
}: {
  square?: boolean;
  height: number;
  round: Round;
  pile: Pile;
  screen: Screen;
  youIn: boolean;
  partnerIn: boolean;
  onGone: () => void;
  i: number;
}) {
  const paint = useWindowPaint();
  const fly = round.show === "fly";
  return (
    <div
      className={`${paint} relative w-full overflow-hidden rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] ${square ? "aspect-square" : "aspect-[4/3]"}`}
    >
      {screen === "show" && (
        <div
          key={i}
          className={`absolute ${fly ? "inset-y-[6%] left-0" : "inset-[5%]"}`}
          style={{
            ...(fly
              ? { width: `${FLY_W * 100}%`, ["--cc-to" as string]: `${(100 / FLY_W).toFixed(1)}%` }
              : {}),
            animation: `${fly ? "cc-fly-v" : "cc-flash"} ${round.ms}ms linear both`,
          }}
          onAnimationEnd={(e) => e.target === e.currentTarget && onGone()}
        >
          <CubePile pile={pile} height={height} />
        </div>
      )}
      {screen === "count" && (
        <div className="absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">
          {youIn ? (partnerIn ? "Both locked in!" : `Waiting for ${PARTNER}…`) : "How many cubes?"}
        </div>
      )}
      {screen === "reveal" && (
        <div className="absolute inset-[5%]">
          <CubePile pile={pile} height={height} />
        </div>
      )}
    </div>
  );
}

function Counter({
  value,
  canCount,
  youIn,
  partnerIn,
  minus,
  plus,
  onLock,
  lockLook,
  tickLook,
}: {
  value: number;
  canCount: boolean;
  youIn: boolean;
  partnerIn: boolean;
  minus: ReturnType<typeof useHold>;
  plus: ReturnType<typeof useHold>;
  onLock: () => void;
  lockLook: LockLook;
  tickLook: TickLook;
}) {
  const side = (label: string, hold: ReturnType<typeof useHold>, icon: ReactNode, k: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={!canCount}
      {...hold}
      className="press flex h-16 w-20 touch-none flex-col items-center justify-center gap-0.5 rounded-[18px] bg-card shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)] select-none disabled:opacity-45"
    >
      {icon}
      <Kbd>{k}</Kbd>
    </button>
  );
  const frame = lockedFrame(lockLook, youIn, BLUE);
  return (
    <div className="cc-rise flex w-full max-w-md flex-col items-center gap-3">
      <div className="flex w-full items-center justify-center gap-4">
        {side("Count down", minus, <Minus className="size-6" strokeWidth={3} />, "F")}
        <span
          className={`relative min-w-32 rounded-[18px] bg-secondary px-4 py-2 text-center ${frame.className}`}
          style={frame.style}
        >
          <CountNumber value={value} look={tickLook} className="text-5xl font-black tabular-nums" />
          {youIn && <LockedMark colour={BLUE} small className="absolute -top-3 -right-3" />}
        </span>
        {side("Count up", plus, <Plus className="size-6" strokeWidth={3} />, "J")}
      </div>
      <button
        type="button"
        disabled={!canCount}
        onClick={onLock}
        className={`${button.primary} h-11 w-full justify-center`}
      >
        <Lock className="size-4" strokeWidth={3} /> {youIn ? "Locked in" : "Lock in"}{" "}
        <Kbd>Space</Kbd>
      </button>
      <p className="h-4 text-sm font-bold text-ink-soft">
        {partnerIn ? `${PARTNER} locked in` : `${PARTNER} is counting…`}
      </p>
    </div>
  );
}

function Won({
  rounds,
  seed,
  mine,
  onAgain,
  onLobby,
}: {
  rounds: Round[];
  seed: number;
  mine: Answer[];
  onAgain: () => void;
  onLobby: () => void;
}) {
  const rows = rowsOf(rounds, seed, mine).filter((r) => r.you);
  const tallest = heightOf(rounds);
  const total = (who: "you" | "partner") => ({
    time: rows.reduce((t, r) => t + r[who]!.ms / 1000, 0),
    penalty: rows.reduce((t, r) => t + PENALTY_S * Math.abs(r[who]!.value - r.pile.count), 0),
  });
  const you = total("you");
  const alex = total("partner");
  const [y, a] = [you.time + you.penalty, alex.time + alex.penalty];
  const outcome = Math.abs(y - a) < 0.05 ? "draw" : y < a ? "you" : "partner";
  const card = (who: string, t: typeof you, colour: Colour, won: boolean) => (
    <div
      className={`flex flex-1 flex-col items-center rounded-[20px] p-3 ${won ? "shadow-[0_0_0_3px_var(--primary-edge)]" : ""}`}
      style={{ background: `color-mix(in oklch, ${colour.colour} 12%, var(--card))` }}
    >
      <span className="text-sm font-bold" style={{ color: colour.ink }}>
        {who}
      </span>
      <span className="text-4xl font-black tabular-nums">{secs(t.time + t.penalty)}</span>
      <span className="text-xs font-bold text-ink-soft tabular-nums">
        {secs(t.time)}
        {t.penalty > 0 && (
          <>
            {" + "}
            <span className="text-pink-ink">{t.penalty} s</span>
          </>
        )}
      </span>
    </div>
  );
  // Each answer: the number with how far off beside it (the owner, round 6), the time, and what it cost.
  // Each answer, laid out the same in every tile (the owner, round 7): the number centred with how far off at its top
  // right, the time, then what it cost (a space kept for it when nothing).
  const cell = (r: (typeof rows)[number], w: "you" | "partner", colour: Colour) => {
    const ans = r[w]!;
    const miss = Math.abs(ans.value - r.pile.count);
    return (
      <span className="flex flex-col items-center leading-tight">
        <span className="relative text-sm font-black tabular-nums" style={{ color: colour.ink }}>
          {ans.value}
          {miss > 0 && (
            <span className="absolute -top-1 left-full ml-px text-[9px] leading-none font-black text-pink-ink">
              {off(ans.value, r.pile.count)}
            </span>
          )}
        </span>
        <span className="text-[10px] font-bold text-ink-soft tabular-nums">
          {secs(ans.ms / 1000)}
        </span>
        <span
          className={`rounded-full px-1 text-[10px] font-black whitespace-nowrap tabular-nums ${miss ? "bg-pink-tint text-pink-ink" : "invisible"}`}
        >
          +{miss * PENALTY_S} s
        </span>
      </span>
    );
  };
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h1 className="flex items-center gap-2 text-3xl font-extrabold">
        <Trophy aria-hidden className="size-8 text-primary" />
        {outcome === "you" ? "You win!" : outcome === "partner" ? `${PARTNER} wins!` : "Draw"}
      </h1>
      <div className="flex w-full gap-3">
        {card("You", you, BLUE, outcome === "you")}
        {card(PARTNER, alex, PINK, outcome === "partner")}
      </div>
      <ol aria-label="Round by round" className="grid w-full grid-cols-5 gap-2">
        {rows.map((r, k) => (
          <li
            key={k}
            className="cc-rise flex flex-col items-center gap-0.5 rounded-[14px] bg-card p-1 shadow-[0_0_0_2px_var(--border)]"
            style={{ animationDelay: `${k * 70}ms` }}
          >
            {/* Which round (7/10) and how many cubes (the cube icon): locked in, round 8. Every tile the same, at one cube size. */}
            <span className="flex h-5 w-full items-center justify-between px-1">
              <span className="flex items-center gap-0.5 text-[10px] font-bold text-ink-soft tabular-nums">
                {k + 1}/{rows.length}
              </span>
              <span className="flex items-center gap-0.5 text-sm font-black tabular-nums">
                {r.pile.count}
                <Box aria-label="cubes" className="size-3.5 text-ink-soft" strokeWidth={2.5} />
              </span>
            </span>
            <div className="aspect-[4/3] w-full overflow-hidden">
              <CubePile pile={r.pile} still height={tallest} />
            </div>
            <span className="flex w-full justify-around">
              {cell(r, "you", BLUE)}
              {cell(r, "partner", PINK)}
            </span>
          </li>
        ))}
      </ol>
      {/* The owner's pattern: Lobby lilac; Again yellow. */}
      <div className="grid w-72 grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onLobby}
          className={`${button.secondary} h-11 w-full justify-center`}
        >
          Lobby
        </button>
        <button
          type="button"
          onClick={onAgain}
          className={`${button.primary} h-11 w-full justify-center`}
        >
          Again
        </button>
      </div>
      <div className="w-full [&>div]:mt-0 [&>div]:pt-3">
        <DateFeedback booth={null} />
      </div>
    </section>
  );
}
