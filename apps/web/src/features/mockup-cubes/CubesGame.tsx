"use client";
/* eslint-disable react-hooks/refs, react-hooks/set-state-in-effect -- (a mockup: the panel's jumps set state directly) */

// MOCKUP (exp/cube-count-mockups), round 3: the game as you'd have it in a room (Dialed In's frame: the glass bar, your
// camera on the left and your partner's on the right, the game in the middle), against a pretend partner, Alex.
// Settings (the difficulty, both agree, Ready) → 10 rounds (3, 2, 1; the pile shows; count with −1 / +1, lock in;
// both locked, the reveal) → who won (more right answers, then the faster in total).
import { COLOURS } from "@magnolia/shared";
import { Check, Lock, LogOut, Minus, Plus, Trophy } from "lucide-react";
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
import { ReadyBox } from "@/features/photobooth/LayoutStep";
import { ThemeToggle } from "@/features/theme/theme";
import { CubePile, Kbd, off, partnerAnswer, STYLE, useHold, type Answer } from "./CubeCount";
import { JUMP_EVENT, useMockup } from "./panel";
import { LEVELS, makePile, type Difficulty, type Pile, type Round } from "./piles";

/** One scale all game: the level's biggest floor and tallest stack. */
const frameOf = (rounds: Round[]) => ({
  size: Math.max(...rounds.map((r) => r.size)),
  height: Math.max(...rounds.map((r) => r.maxHeight ?? r.pattern!.layers)),
});

const PARTNER = "Alex";
const BLUE = COLOURS.find((c) => c.id === "blue")!;
const PINK = COLOURS.find((c) => c.id === "pink")!;
const READY_MS = 3000;
const REVEAL_MS = 4000;
/** The flying pile is 62% of the window wide: fully off the left, to fully off the right (100 / 0.62). */
const FLY_W = 0.62;

const LEVEL_TEXT: Record<Difficulty, string> = {
  easy: "Up to 14 cubes, small floors, one ball at the end",
  normal: "Up to 24 cubes, floors up to 5 × 5, balls from round 7",
  hard: "Up to 37 cubes, taller stacks, flashes down to half a second",
};
const LEVEL_NAME: Record<Difficulty, string> = { easy: "Easy", normal: "Normal", hard: "Hard" };

type Screen = "settings" | "ready" | "show" | "count" | "reveal" | "won";

export function CubesGame() {
  const name = useMockup("name");
  const nextMode = useMockup("next");
  const startAt = useMockup("start");
  const scale = useMockup("scale");
  const [screen, setScreen] = useState<Screen>("settings");
  const [mineLevel, setMineLevel] = useState<Difficulty>("normal");
  const [theirLevel, setTheirLevel] = useState<Difficulty>("normal");
  const [ready, setReady] = useState({ host: false, guest: false });
  const [seed, setSeed] = useState(4242);
  const [i, setI] = useState(0);
  const [mine, setMine] = useState<Answer[]>([]);
  const [partnerIn, setPartnerIn] = useState(false);
  const [value, setValue] = useState(0);
  const [left, setLeft] = useState(3);
  // (A jump can play one chosen round: the Normal round that appears, flies or flashes.)
  const [only, setOnly] = useState<Round | null>(null);
  const cue = useRef(0);
  const level = mineLevel;
  const rounds = LEVELS[level];
  const round = only ?? rounds[i]!;
  const pile = useMemo(() => makePile(seed + i, round), [seed, i, round]);
  const partner = useMemo(() => partnerAnswer(seed + i, pile.count, i), [seed, i, pile.count]);
  const youIn = mine.length > i;
  const canCount = screen === "count" && !youIn;
  const startValue = useCallback(
    (r: Round) => (startAt === "grid" ? r.size * r.size : 0),
    [startAt],
  );

  // The pretend partner: follows your difficulty after a moment; presses Ready a moment after you.
  useEffect(() => {
    if (screen !== "settings" || mineLevel === theirLevel) return;
    const id = setTimeout(() => setTheirLevel(mineLevel), 1600);
    return () => clearTimeout(id);
  }, [screen, mineLevel, theirLevel]);
  useEffect(() => {
    if (screen !== "settings" || !ready.host || ready.guest) return;
    const id = setTimeout(() => setReady((r) => ({ ...r, guest: true })), 900);
    return () => clearTimeout(id);
  }, [screen, ready]);

  const begin = useCallback(
    (at: number) => {
      setI(at);
      setPartnerIn(false);
      setValue(startValue(only ?? rounds[at]!));
      setLeft(3);
      setReady({ host: false, guest: false });
      setScreen("ready");
    },
    [only, rounds, startValue],
  );
  useEffect(() => {
    if (screen === "settings" && ready.host && ready.guest) {
      const id = setTimeout(() => (setMine([]), begin(0)), 500);
      return () => clearTimeout(id);
    }
  }, [screen, ready, begin]);

  const gone = useCallback(() => {
    cue.current = performance.now();
    setScreen((s) => (s === "show" ? "count" : s));
  }, []);
  const next = useCallback(() => {
    if (only) return (setOnly(null), setScreen("settings"));
    if (i + 1 >= rounds.length) return setScreen("won");
    begin(i + 1);
  }, [only, i, rounds.length, begin]);

  useEffect(() => {
    if (screen === "ready") {
      if (left === 0) return setScreen("show");
      const id = setTimeout(() => setLeft((l) => l - 1), READY_MS / 3);
      return () => clearTimeout(id);
    }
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
        const id = setTimeout(() => setScreen("reveal"), 700);
        return () => clearTimeout(id);
      }
    }
    if (screen === "reveal") {
      if (nextMode === "auto") {
        const id = setTimeout(next, REVEAL_MS);
        return () => clearTimeout(id);
      }
      if (ready.host && ready.guest) {
        const id = setTimeout(next, 400);
        return () => clearTimeout(id);
      }
      if (ready.host && !ready.guest) {
        const id = setTimeout(() => setReady((r) => ({ ...r, guest: true })), 1200);
        return () => clearTimeout(id);
      }
    }
  }, [screen, left, round, gone, partnerIn, partner.ms, youIn, next, nextMode, ready]);

  const step = useCallback((d: number) => setValue((v) => Math.max(0, Math.min(99, v + d))), []);
  const lock = useCallback(() => {
    if (!canCount) return;
    setMine((m) => [...m.slice(0, i), { value, ms: Math.round(performance.now() - cue.current) }]);
  }, [canCount, value, i]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (screen !== "count" && screen !== "show") return;
      if (k === " ") e.preventDefault();
      if (!canCount) return;
      if (k === "f") step(-1);
      else if (k === "j") step(1);
      else if (k === " ") lock();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, canCount, step, lock]);
  const minus = useHold(() => step(-1), canCount);
  const plus = useHold(() => step(1), canCount);

  // The panel's jumps.
  const jump = useRef<(to: string) => void>(() => {});
  jump.current = (to) => {
    const normal = LEVELS.normal;
    const pick = (ok: (r: Round) => boolean) => normal.findIndex(ok);
    const fake = (you: (c: number, k: number) => number) =>
      LEVELS[level].map((r, k) => {
        const c = makePile(seed + k, r).count;
        return { value: you(c, k), ms: 1800 + ((k * 731) % 2400) };
      });
    setOnly(null);
    setReady({ host: false, guest: false });
    if (to === "settings") return (setMine([]), setScreen("settings"));
    if (to === "won" || to === "lost") {
      setMine(fake((c, k) => (to === "won" ? c : k % 2 ? c - 1 : k % 3 ? c + 1 : c)));
      return setScreen("won");
    }
    const at =
      to === "fly"
        ? pick((r) => r.show === "fly")
        : to === "pattern"
          ? pick((r) => !!r.pattern)
          : 2;
    setMineLevel("normal");
    setTheirLevel("normal");
    setOnly(normal[at]!);
    setMine([]);
    setI(0);
    setPartnerIn(false);
    setValue(startValue(normal[at]!));
    if (to === "ready") return (setLeft(3), setScreen("ready"));
    if (to === "appear" || to === "fly" || to === "pattern") return (setLeft(0), setScreen("show"));
    cue.current = performance.now();
    if (to === "count") return setScreen("count");
    const c = makePile(seed, normal[at]!).count;
    if (to === "locked")
      return (setValue(c - 1), setMine([{ value: c - 1, ms: 3400 }]), setScreen("count"));
    if (to === "reveal")
      return (setMine([{ value: c - 1, ms: 3400 }]), setPartnerIn(true), setScreen("reveal"));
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
  const middle =
    screen === "settings" ? (
      <Settings
        name={name}
        mine={mineLevel}
        theirs={theirLevel}
        onPick={setMineLevel}
        ready={ready}
        onReady={(r) => setReady((x) => ({ ...x, host: r }))}
      />
    ) : screen === "ready" ? (
      <div className="flex flex-col items-center gap-3">
        <div className="grid aspect-[4/3] w-full place-items-center rounded-[22px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]">
          <span key={left} className="cs-pop text-[9rem] leading-none font-black tabular-nums">
            {Math.max(1, left)}
          </span>
        </div>
        <h2 className="font-bold">Get ready to count</h2>
      </div>
    ) : screen === "won" ? (
      <Won
        name={name}
        rounds={only ? [round] : rounds}
        seed={seed}
        mine={mine}
        onAgain={() => (setSeed((s) => s + 97), setMine([]), begin(0))}
        onLobby={() => setScreen("settings")}
      />
    ) : (
      <section className={`${panel} flex flex-col items-center gap-4 p-5`}>
        <Window
          frame={scale === "same" ? frameOf(rounds) : undefined}
          round={round}
          pile={pile}
          screen={screen}
          youIn={youIn}
          partnerIn={partnerIn}
          onGone={gone}
          i={i}
        />
        {screen === "reveal" ? (
          nextMode === "auto" ? (
            <button
              type="button"
              onClick={next}
              className="relative h-11 w-full max-w-md overflow-hidden rounded-full bg-secondary text-sm font-black shadow-[0_3px_0_var(--edge)]"
            >
              <span
                className="absolute inset-0 origin-left bg-[color-mix(in_oklch,var(--primary)_45%,transparent)]"
                style={{ animation: `cc-bar ${REVEAL_MS}ms linear both` }}
              />
              <span className="relative">
                {i + 1 >= rounds.length && !only ? "See who won" : "Next round"}
              </span>
            </button>
          ) : (
            <ReadyBox
              you="host"
              ready={ready}
              partnerName={PARTNER}
              label={i + 1 >= rounds.length && !only ? "See who won" : "Next"}
              pressedLabel="Not yet"
              onReady={(r) => setReady((x) => ({ ...x, host: r }))}
              buttonClass="w-full max-w-md"
            />
          )
        ) : (
          <Counter
            value={you ? you.value : value}
            canCount={canCount}
            youIn={youIn}
            showing={screen === "show"}
            partnerIn={partnerIn}
            minus={minus}
            plus={plus}
            onLock={lock}
          />
        )}
      </section>
    );

  return (
    <div className="cc-stone relative mx-auto flex min-h-dvh max-w-[90rem] flex-1 flex-col px-4 pt-3 pb-24 sm:px-8">
      <style>{STYLE}</style>
      <header className="glass-bar sticky top-3 z-40 -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-[28px] px-3 py-3 sm:-mx-5 sm:px-6 sm:py-3.5 lg:grid lg:grid-cols-[auto_1fr_auto]">
        <span className="pt-0.5 pb-1 font-hand text-[28px] leading-none font-bold sm:text-[34px]">
          Magnolia
        </span>
        <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
          <Bar
            name={name}
            screen={screen}
            i={only ? 0 : i}
            total={only ? 1 : rounds.length}
            rows={rowsOf(only ? [round] : rounds, seed, mine)}
          />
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
            colour={BLUE.colour}
            locked={(screen === "count" || screen === "reveal") && youIn}
          />
          {revealing && <AnswerCard who="You" colour={BLUE} a={you!} count={pile.count} />}
        </div>
        <div key={`${screen}-${i}`} className="cs-fade order-1 lg:order-2">
          {middle}
        </div>
        <div className="order-3 flex flex-col gap-3">
          <Camera
            who={PARTNER}
            colour={PINK.colour}
            locked={(screen === "count" || screen === "reveal") && partnerIn}
          />
          {revealing && <AnswerCard who={PARTNER} colour={PINK} a={partner} count={pile.count} />}
        </div>
      </main>
    </div>
  );
}

function rowsOf(rounds: Round[], seed: number, mine: Answer[]) {
  return rounds.map((r, k) => {
    const pile = makePile(seed + k, r);
    return { pile, you: mine[k], partner: partnerAnswer(seed + k, pile.count, k) };
  });
}

/** The bar's middle: the name at the settings; then a pill per round (all 10: it's a set number), a ✓ dot for each
 * of you who was spot on. */
function Bar({
  name,
  screen,
  i,
  total,
  rows,
}: {
  name: string;
  screen: Screen;
  i: number;
  total: number;
  rows: ReturnType<typeof rowsOf>;
}) {
  if (screen === "settings")
    return (
      <span className="rounded-full bg-foreground px-3 py-1 text-sm font-extrabold text-background">
        {name}
      </span>
    );
  return (
    <ol aria-label="Rounds" className="flex flex-wrap items-center justify-center gap-1.5 text-sm">
      {Array.from({ length: total }, (_, k) => {
        const r = rows[k]!;
        const done = !!r.you && (k < i || screen === "reveal" || screen === "won");
        const now = k === i && screen !== "won";
        return (
          <li
            key={k}
            className={`flex h-7 min-w-7 items-center justify-center gap-1 rounded-full px-2 ${now ? "bg-foreground font-extrabold text-background" : "bg-secondary text-muted-foreground"}`}
          >
            <span className={done ? "opacity-60" : ""}>{k + 1}</span>
            {done && (
              <span className="flex -space-x-1">
                {r.you!.value === r.pile.count && <Dot colour={BLUE.colour} />}
                {r.partner.value === r.pile.count && <Dot colour={PINK.colour} />}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

const Dot = ({ colour }: { colour: string }) => (
  <span className="size-3 shrink-0 rounded-full ring-2 ring-card" style={{ background: colour }} />
);

function Camera({ who, colour, locked }: { who: string; colour: string; locked: boolean }) {
  return (
    <figure
      className="halo relative aspect-[3/4] rounded-[22px] bg-card"
      style={{ "--person-color": colour } as CSSProperties}
    >
      <div
        className="absolute inset-0 grid place-items-center overflow-hidden rounded-[20px]"
        style={{
          background: `linear-gradient(160deg, color-mix(in oklch, ${colour} 30%, var(--muted)), var(--muted))`,
        }}
      >
        <span className="text-6xl font-black text-foreground/25">
          {who === "You" ? "You" : who[0]}
        </span>
      </div>
      {/* Locked in: pops on the camera, so you see it on your partner's too. */}
      {locked && (
        <span className="cc-pop absolute top-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-primary px-3 py-1.5 text-sm font-black text-primary-foreground shadow-[0_3px_0_var(--edge)]">
          <Lock aria-hidden className="size-4" strokeWidth={3} /> Locked in
        </span>
      )}
      <figcaption className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--on-video)] px-3 py-1 text-sm font-bold text-[var(--on-video-foreground)]">
        <span className="size-2.5 rounded-full" style={{ background: colour }} />
        {who}
      </figcaption>
    </figure>
  );
}

function Settings({
  name,
  mine,
  theirs,
  onPick,
  ready,
  onReady,
}: {
  name: string;
  mine: Difficulty;
  theirs: Difficulty;
  onPick: (d: Difficulty) => void;
  ready: { host: boolean; guest: boolean };
  onReady: (r: boolean) => void;
}) {
  const agree = mine === theirs;
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h1 className="text-2xl font-extrabold">{name}</h1>
      <p className="max-w-sm text-center text-sm text-ink-soft">
        See a pile of cubes for a moment, then count them, hidden ones too, most right wins
      </p>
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
        <div className="relative h-2 w-full">
          {!agree && (
            <button
              type="button"
              onClick={() => onPick(theirs)}
              className="absolute top-0 left-1/2 -translate-x-1/2 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap hover:underline"
              style={{ background: PINK.tint, color: PINK.ink }}
            >
              {PARTNER} wants {LEVEL_NAME[theirs]}
            </button>
          )}
        </div>
      </div>
      <p className="-mt-1 text-center text-xs text-ink-soft">10 rounds · {LEVEL_TEXT[mine]}</p>
      {/* How to count (as Dialed In's sound check box). */}
      <div className="flex w-full max-w-md flex-col items-center gap-2 rounded-2xl bg-secondary p-4">
        <p className="text-sm font-bold text-ink-soft">How to count</p>
        <div className="flex items-center gap-3 text-sm font-bold">
          <span className="flex items-center gap-1">
            <Minus className="size-4" strokeWidth={3} /> <Kbd>F</Kbd>
          </span>
          <span className="flex items-center gap-1">
            <Plus className="size-4" strokeWidth={3} /> <Kbd>J</Kbd>
          </span>
          <span className="flex items-center gap-1">
            <Lock className="size-4" strokeWidth={3} /> Lock in <Kbd>Space</Kbd>
          </span>
        </div>
        <p className="text-center text-xs text-ink-soft">
          Hidden cubes count, the bouncing balls don&apos;t
        </p>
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

/** The window: the same size all game; the pile shows only inside it. */
function Window({
  frame,
  round,
  pile,
  screen,
  youIn,
  partnerIn,
  onGone,
  i,
}: {
  frame: { size: number; height: number } | undefined;
  round: Round;
  pile: Pile;
  screen: Screen;
  youIn: boolean;
  partnerIn: boolean;
  onGone: () => void;
  i: number;
}) {
  const fly = round.show === "fly";
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[22px] bg-[color-mix(in_oklch,var(--primary)_10%,var(--card))] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]">
      {screen === "show" && (
        <div
          key={i}
          className={`absolute ${fly ? "inset-y-[8%] left-0" : "inset-[6%]"}`}
          style={{
            ...(fly
              ? { width: `${FLY_W * 100}%`, ["--cc-to" as string]: `${(100 / FLY_W).toFixed(1)}%` }
              : {}),
            animation: `${fly ? "cc-fly-v" : "cc-flash"} ${round.ms}ms linear both`,
          }}
          onAnimationEnd={(e) => e.target === e.currentTarget && onGone()}
        >
          <CubePile pile={pile} frame={frame} />
        </div>
      )}
      {screen === "count" && (
        <div className="absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">
          {youIn ? (partnerIn ? "Both locked in!" : `Waiting for ${PARTNER}…`) : "How many cubes?"}
        </div>
      )}
      {screen === "reveal" && (
        <>
          <div className="absolute inset-[6%]">
            <CubePile pile={pile} frame={frame} />
          </div>
          <span className="cc-pop absolute top-4 left-1/2 -translate-x-1/2 rounded-full bg-primary px-4 py-1 text-xl font-black whitespace-nowrap text-primary-foreground shadow-[0_3px_0_var(--edge)]">
            {pile.count} cubes
          </span>
        </>
      )}
    </div>
  );
}

function Counter({
  value,
  canCount,
  youIn,
  showing,
  partnerIn,
  minus,
  plus,
  onLock,
}: {
  value: number;
  canCount: boolean;
  youIn: boolean;
  showing: boolean;
  partnerIn: boolean;
  minus: ReturnType<typeof useHold>;
  plus: ReturnType<typeof useHold>;
  onLock: () => void;
}) {
  const side = (label: string, hold: ReturnType<typeof useHold>, icon: ReactNode, key: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={!canCount}
      {...hold}
      className="press flex h-16 w-20 touch-none flex-col items-center justify-center gap-0.5 rounded-[18px] bg-card shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)] select-none disabled:opacity-45"
    >
      {icon}
      <Kbd>{key}</Kbd>
    </button>
  );
  return (
    <div className="flex w-full max-w-md flex-col items-center gap-3">
      <div className="flex w-full items-center justify-center gap-4">
        {side("One fewer", minus, <Minus className="size-6" strokeWidth={3} />, "F")}
        <span
          className={`relative min-w-28 rounded-[18px] bg-secondary px-4 py-2 text-center text-5xl font-black tabular-nums ${showing ? "opacity-45" : ""}`}
        >
          {value}
          {youIn && (
            <Lock
              className="cc-pop absolute -top-2 -right-2 size-7 rounded-full bg-primary p-1.5 text-primary-foreground"
              strokeWidth={3}
            />
          )}
        </span>
        {side("One more", plus, <Plus className="size-6" strokeWidth={3} />, "J")}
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
        {showing
          ? "Count once it's gone"
          : partnerIn
            ? `${PARTNER} locked in`
            : `${PARTNER} is counting…`}
      </p>
    </div>
  );
}

function AnswerCard({
  who,
  colour,
  a,
  count,
}: {
  who: string;
  colour: (typeof COLOURS)[number];
  a: Answer;
  count: number;
}) {
  const spot = a.value === count;
  return (
    <div
      className={`cc-pop flex flex-col items-center gap-0.5 rounded-[22px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] ${spot ? "outline-3 outline-primary-edge" : ""}`}
    >
      <span className="text-sm font-bold" style={{ color: colour.ink }}>
        {who}
      </span>
      <span className="text-5xl font-black tabular-nums">{a.value}</span>
      <span
        className={`flex items-center gap-1 text-base font-black ${spot ? "text-green-700 dark:text-green-400" : "text-ink-soft"}`}
      >
        {spot && <Check className="size-4" strokeWidth={3} />}
        {off(a.value, count)}
      </span>
      <span className="text-xs font-bold text-ink-soft tabular-nums">
        {(a.ms / 1000).toFixed(1)} s
      </span>
    </div>
  );
}

function Won({
  name,
  rounds,
  seed,
  mine,
  onAgain,
  onLobby,
}: {
  name: string;
  rounds: Round[];
  seed: number;
  mine: Answer[];
  onAgain: () => void;
  onLobby: () => void;
}) {
  const rows = rowsOf(rounds, seed, mine).filter((r) => r.you);
  const tally = (who: "you" | "partner") => ({
    right: rows.filter((r) => r[who]!.value === r.pile.count).length,
    ms: rows.reduce((a, r) => a + r[who]!.ms, 0),
  });
  const you = tally("you");
  const alex = tally("partner");
  const youWin = you.right > alex.right || (you.right === alex.right && you.ms < alex.ms);
  const card = (who: string, t: typeof you, colour: (typeof COLOURS)[number], won: boolean) => (
    <div
      className={`flex flex-1 flex-col items-center rounded-[20px] p-3 ${won ? "shadow-[0_0_0_3px_var(--primary-edge)]" : ""}`}
      style={{ background: `color-mix(in oklch, ${colour.colour} 12%, var(--card))` }}
    >
      <span className="text-sm font-bold" style={{ color: colour.ink }}>
        {who}
      </span>
      <span className="text-4xl font-black tabular-nums">
        {t.right}
        <span className="text-lg text-ink-soft">/{rows.length}</span>
      </span>
      <span className="text-xs font-bold text-ink-soft">
        spot on · {(t.ms / 1000).toFixed(1)} s in all
      </span>
    </div>
  );
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h1 className="flex items-center gap-2 text-3xl font-extrabold">
        <Trophy aria-hidden className="size-8 text-primary" />
        {youWin ? "You win!" : `${PARTNER} wins!`}
      </h1>
      <p className="-mt-2 text-center text-xs text-ink-soft">
        {name}: more spot on wins; the same, the faster in total
      </p>
      <div className="flex w-full gap-3">
        {card("You", you, BLUE, youWin)}
        {card(PARTNER, alex, PINK, !youWin)}
      </div>
      <ol aria-label="Round by round" className="grid w-full grid-cols-5 gap-2">
        {rows.map((r, k) => (
          <li
            key={k}
            className="cs-rise flex flex-col items-center gap-0.5 rounded-[14px] bg-card p-1 shadow-[0_0_0_2px_var(--border)]"
          >
            <span className="text-[10px] font-bold text-ink-soft">Round {k + 1}</span>
            <div className="aspect-square w-full">
              <CubePile pile={r.pile} still />
            </div>
            <span className="rounded-full bg-primary px-2 text-sm font-black text-primary-foreground tabular-nums">
              {r.pile.count}
            </span>
            <span className="flex w-full justify-around text-sm font-black tabular-nums">
              {(
                [
                  ["you", BLUE],
                  ["partner", PINK],
                ] as const
              ).map(([w, c]) => (
                <span
                  key={w}
                  className={r[w]!.value === r.pile.count ? "" : "line-through opacity-50"}
                  style={{ color: c.ink }}
                >
                  {r[w]!.value}
                </span>
              ))}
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
    </section>
  );
}
