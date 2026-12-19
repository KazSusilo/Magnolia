"use client";

// MOCKUP (exp/perfect-pitch-mockups): Perfect Pitch, played in this browser against a pretend partner ("Alex"), so
// the screens and sounds can be tried before the spec. Colour Match's structure, with a tone instead of a colour.
// The real game will be refereed by the room, as Colour Match.
import { Infinity as InfinityIcon, LogOut, Play, Square, Timer, Trophy, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { button, panel } from "@/components/ui/styles";
import { ThemeToggle } from "@/features/theme/theme";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { JUMP_EVENT, TEST_EVENT, useMockup } from "@/features/mockup/mockup";
import { SoundPicture, type WaveStyle } from "./SoundPicture";
import { DialFace, PitchDial, type DialLook } from "./PitchDial";
import {
  allowSound,
  offWords,
  playTone,
  score,
  soundAllowed,
  toHz,
  toPos,
  type Tone,
  type ToneKind,
} from "./tone";

const PARTNER = "Alex";
const YOU_COLOUR = "#2f62d6";
const ALEX_COLOUR = "#e8579c";
/** The note itself: Magnolia's yellow (the owner, round 5: not gold). */
const NOTE_COLOUR = "var(--primary)";
/**
 * The pitches written round the dial, evenly spaced (round 6, the owner: "200 to 300 seems so much bigger than 300
 * to 400"): each step the same size to the ear and on the dial, 150 × 8^(k/6), rounded to the nearest 10.
 */
const DIAL_LABELS: Array<[number, string]> = Array.from({ length: 7 }, (_, k) => [
  k / 6,
  String(Math.round((150 * Math.pow(8, k / 6)) / 10) * 10),
]);
const HEAR = [1, 3, 5] as const;
const ANSWER = [10, 20, 30, null] as const;
/** First to 3 or first to 5 (round 9: much like best of 5 and best of 7). */
const BEST = [3, 5] as const;
type Settings = { hear: number; answer: number | null; bestOf: number };
type Played = { target: number; you: number | null; alex: number | null; scores: [number, number] };
type Screen = "settings" | "ready" | "listen" | "match" | "reveal" | "won";

/** Moves between screens with the browser's view transitions (Colour Match's: things glide, the rest cross-fades). */
function go(update: () => void) {
  type Glide = { ready?: Promise<void>; finished?: Promise<void>; updateCallbackDone?: Promise<void> };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => Glide };
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  // (Round 3: a glide asked for while the tab is in the background is refused by the browser, which the dev page
  // showed as errors: there, and if one is refused anyway, the screen just changes.)
  // (Round 10: Suit Yourself's way instead, each screen fading up as it comes in: see the middle's key.)
  void reduced;
  return update();
  if (!doc.startViewTransition || document.hidden) return update();
  const g = doc.startViewTransition(() => flushSync(update));
  for (const p of [g.ready, g.finished, g.updateCallbackDone]) p?.catch(() => {});
}
const glide = (name: string): CSSProperties => ({ viewTransitionName: name });
/** The 3-2-1 before each note (the owner, round 2: so you're ready to listen). */
const GET_READY_MS = 3000;

const secs = (v: number | null) => (v === null ? "No limit" : `${v}s`);
const hz = (f: number) => `${Math.round(f).toLocaleString()} Hz`;

/** The range (the owner, round 3: 150 to 1,200 Hz). */
const LO = 150;
const HI = 1200;
function useRange(): [number, number] {
  return [LO, HI];
}
/** A moment of quiet as the matching starts, so your note coming in doesn't tell you if you're above or below. */
const QUIET_MS = 900;
function useVolume() {
  const [v, setV] = useState(0.25);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("mockup:pp:volume");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (saved !== null) setV(Number(saved));
    } catch {
      // (Storage blocked: the quiet default.)
    }
  }, []);
  const set = (x: number) => {
    setV(x);
    localStorage.setItem("mockup:pp:volume", String(x));
  };
  return [v, set] as const;
}

/** One tone at a time: starts, glides, stops; follows the volume. */
function useTonePlayer(kind: ToneKind, volume: number) {
  const tone = useRef<Tone | null>(null);
  const [playing, setPlaying] = useState(false);
  const stop = useCallback(() => {
    tone.current?.stop();
    tone.current = null;
    setPlaying(false);
  }, []);
  const play = useCallback(
    (f: number) => {
      if (tone.current) return tone.current.setFreq(f);
      tone.current = playTone(kind, f, volume);
      setPlaying(true);
    },
    [kind, volume],
  );
  useEffect(() => tone.current?.setVolume(volume), [volume]);
  useEffect(() => () => tone.current?.stop(), []);
  // (A new tone type: the next sound uses it.)
  useEffect(() => stop, [kind, stop]);
  // (The same object between draws: the reveal's timer used to restart on every tick and never fire. Round 3.)
  return useMemo(() => ({ play, stop, playing }), [play, stop, playing]);
}

export function PerfectPitchGame() {
  const name = useMockup("name");
  // Locked in (round 5): tone 1, the strings, blurred while the note plays, your guess heard until you lock in.
  const kind: ToneKind = "room";
  // Locked in (round 8): the strings; bars behind the blur.
  const wave: WaveStyle = "strings";
  // Locked in (round 9): first to 3 or 5.
  const format: string = "firstto";
  const recap = "dial";
  // Locked in (round 6): dial B, the knob.
  const dialLook: DialLook = "knob";
  const dialLabels = DIAL_LABELS;
  // (Round 7: the reveal stays A; behind the blur, the look you didn't pick.)
  const layout: string = "sides";
  const behind: WaveStyle = "bars";
  const guessMode = "always";
  const zeroAt = useMockup("score") === "half" ? 600 : 1200;
  const [lo, hi] = useRange();
  const [volume, setVolume] = useVolume();
  const player = useTonePlayer(kind, volume);

  const [screen, setScreen] = useState<Screen>("settings");
  // (The owner, round 2: 5 s, 30 s, best of 5.)
  // (The owner, round 8: 3 s to hear, 20 s to answer.)
  const [settings, setSettings] = useState<Settings>({ hear: 3, answer: 20, bestOf: 3 });
  const [rounds, setRounds] = useState<Played[]>([]);
  const [target, setTarget] = useState(440);
  const [guessPos, setGuessPos] = useState(0.5);
  const [alexGuess, setAlexGuess] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [dragging, setDragging] = useState(false);
  const [needTap, setNeedTap] = useState(false);
  const [ready, setReady] = useState(false);
  const [quietUntil, setQuietUntil] = useState(0);

  // The room's clock, roughly: ticks while something counts down.
  useEffect(() => {
    if (deadline === null) return;
    const id = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(id);
  }, [deadline]);

  const newTarget = () => toHz(0.05 + Math.random() * 0.9, lo, hi);
  const startRound = useCallback(() => {
    const t = toHz(0.05 + Math.random() * 0.9, lo, hi);
    setTarget(t);
    setGuessPos(0.15 + Math.random() * 0.7);
    setAlexGuess(null);
    setLocked(false);
    go(() => setScreen("ready"));
    setNow(Date.now());
    setDeadline(Date.now() + GET_READY_MS);
    if (!soundAllowed()) setNeedTap(true);
  }, [lo, hi]);

  // Get ready: 3, 2, 1, then the note.
  useEffect(() => {
    if (screen !== "ready" || needTap) return;
    setDeadline(Date.now() + GET_READY_MS);
    const id = setTimeout(() => {
      go(() => setScreen("listen"));
      setNow(Date.now());
      setDeadline(Date.now() + settings.hear * 1000);
    }, GET_READY_MS);
    return () => clearTimeout(id);
  }, [screen, needTap, settings.hear]);

  // Listening: the note plays for the "hear it" time, then the matching starts.
  useEffect(() => {
    if (screen !== "listen" || needTap) return;
    player.play(target);
    const id = setTimeout(() => {
      player.stop();
      go(() => setScreen("match"));
      setQuietUntil(Date.now() + QUIET_MS);
      setTimeout(() => setNow(Date.now()), QUIET_MS + 20);
      setDeadline(settings.answer === null ? null : Date.now() + settings.answer * 1000);
      setNow(Date.now());
    }, settings.hear * 1000);
    return () => {
      clearTimeout(id);
      player.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, needTap, target]);

  // Matching: your guess plays (all the time, or only while you drag), until you lock in.
  const guessHz = toHz(guessPos, lo, hi);
  const sounding =
    screen === "match" &&
    !locked &&
    (guessMode === "always" || dragging) &&
    !needTap &&
    now >= quietUntil;
  useEffect(() => {
    if (sounding) player.play(guessHz);
    else if (screen === "match") player.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sounding, guessHz]);

  // The pretend partner: locks in a guess near the note after a few seconds.
  useEffect(() => {
    if (screen !== "match") return;
    const id = setTimeout(
      () => {
        const off = (Math.random() - 0.5) * 900;
        setAlexGuess(Math.min(hi, Math.max(lo, target * Math.pow(2, off / 1200))));
      },
      2000 + Math.random() * 3000,
    );
    return () => clearTimeout(id);
  }, [screen, target, lo, hi]);

  const finishRound = useCallback(
    (you: number | null) => {
      player.stop();
      const alex = alexGuess ?? target * Math.pow(2, (Math.random() - 0.5) * 0.8);
      setRounds((r) => [
        ...r,
        {
          target,
          you,
          alex,
          scores: [you === null ? 0 : score(you, target, zeroAt), score(alex, target, zeroAt)],
        },
      ]);
      setDeadline(null);
      setReady(false);
      go(() => setScreen("reveal"));
    },
    [alexGuess, target, zeroAt, player],
  );
  // Both locked in: the reveal.
  const finishRef = useRef(finishRound);
  useEffect(() => {
    finishRef.current = finishRound;
  });
  const lockedHz = useRef(guessHz);
  if (!locked) lockedHz.current = guessHz;
  const bothIn = screen === "match" && locked && alexGuess !== null;
  useEffect(() => {
    if (!bothIn) return;
    const id = setTimeout(() => finishRef.current(lockedHz.current), 400);
    return () => clearTimeout(id);
  }, [bothIn]);
  // Time's up: what the slider shows is locked in.
  const left = deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  useEffect(() => {
    if (screen === "match" && left === 0 && !locked) setLocked(true);
  }, [screen, left, locked]);

  const point = (r: Played) =>
    r.scores[0] === r.scores[1] ? (r.scores[0] === 0 ? "none" : "both") : r.scores[0] > r.scores[1] ? "you" : "alex";
  const totals = rounds.reduce(
    (t, r) => {
      if (format === "total")
        return { you: t.you + (r.scores[0] ?? 0), alex: t.alex + (r.scores[1] ?? 0) };
      const p = point(r);
      return { you: t.you + (p === "you" || p === "both" ? 1 : 0), alex: t.alex + (p === "alex" || p === "both" ? 1 : 0) };
    },
    { you: 0, alex: 0 },
  );
  // (Round 8, three formats to try: best of N; first to N; N rounds, every point counts.)
  const n = settings.bestOf;
  const most = format === "firstto" ? 2 * n - 1 : n;
  const over =
    format === "total"
      ? rounds.length >= n
      : format === "firstto"
        ? totals.you >= n || totals.alex >= n || rounds.length >= most
        : totals.you >= Math.ceil(n / 2) || totals.alex >= Math.ceil(n / 2) || rounds.length >= n;

  const next = () => {
    if (over) return go(() => setScreen("won"));
    startRound();
  };
  // The deciding round (round 9): its reveal stays 3 s, then who won, by itself (as Colour Match).
  useEffect(() => {
    if (screen !== "reveal" || !over) return;
    const id = setTimeout(() => go(() => setScreen("won")), 3000);
    return () => clearTimeout(id);
  }, [screen, over]);
  // Next round: the pretend partner is ready a moment after you.
  useEffect(() => {
    if (screen !== "reveal" || !ready) return;
    const id = setTimeout(next, 900);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, ready]);

  // The panel's jumps, and its range test.
  const jumpRef = useRef<(to: string) => void>(() => {});
  jumpRef.current = (to) => {
    player.stop();
    setNeedTap(false);
    if (to === "settings") {
      setRounds([]);
      setScreen("settings");
      setReady(false);
    } else if (to === "listen") startRound();
    else if (to === "match") {
      setTarget(newTarget());
      setGuessPos(0.3);
      setLocked(false);
      setAlexGuess(null);
      setScreen("match");
      setDeadline(settings.answer === null ? null : Date.now() + settings.answer * 1000);
    } else if (to === "reveal") {
      const t = toHz(0.35 + Math.random() * 0.3, lo, hi);
      const you = t * Math.pow(2, 150 / 1200);
      const alex = t * Math.pow(2, -420 / 1200);
      setTarget(t);
      setRounds([{ target: t, you, alex, scores: [score(you, t, zeroAt), score(alex, t, zeroAt)] }]);
      setReady(false);
      setScreen("reveal");
    } else if (to === "won" || to === "draw") {
      const mk = (you: number, alex: number): Played => {
        const t = newTarget();
        const g = (c: number) => t * Math.pow(2, c / 1200);
        return { target: t, you: g(you), alex: g(alex), scores: [score(g(you), t, zeroAt), score(g(alex), t, zeroAt)] };
      };
      setRounds(
        to === "won"
          ? [mk(40, 300), mk(-500, 90), mk(20, -260), mk(-60, 700)]
          : [mk(40, 300), mk(-500, 90), mk(1300, 1300), mk(20, -260), mk(-600, 50)],
      );
      setSettings((s) => ({ ...s, bestOf: 3 }));
      setScreen("won");
    }
  };
  useEffect(() => {
    const on = (e: Event) => jumpRef.current((e as CustomEvent<string>).detail);
    const test = (e: Event) => {
      void allowSound().then(() => {
        const t = playTone(kind, (e as CustomEvent<string>).detail === "low" ? lo : hi, volume);
        setTimeout(() => t.stop(), 1500);
      });
    };
    window.addEventListener(JUMP_EVENT, on);
    window.addEventListener(TEST_EVENT, test);
    const first = sessionStorage.getItem("mockup:pp:jump");
    if (first) {
      sessionStorage.removeItem("mockup:pp:jump");
      jumpRef.current(first);
    }
    return () => {
      window.removeEventListener(JUMP_EVENT, on);
      window.removeEventListener(TEST_EVENT, test);
    };
  }, [kind, lo, hi, volume]);

  const last = rounds.at(-1);
  const callPaused = screen === "ready" || screen === "listen" || screen === "match";
  // At the reveal, the sound icon shows on each camera for a moment (round 8), then goes.
  const [soundBack, setSoundBack] = useState(false);
  useEffect(() => {
    if (screen !== "reveal") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSoundBack(true);
    const id = setTimeout(() => setSoundBack(false), 1800);
    return () => clearTimeout(id);
  }, [screen]);

  return (
    <div className="relative mx-auto flex min-h-dvh max-w-[90rem] flex-1 flex-col px-4 pt-3 pb-24 sm:px-8">
      <header className="glass-bar sticky top-3 z-40 -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-[28px] px-3 py-3 sm:-mx-5 sm:px-6 sm:py-3.5 lg:grid lg:grid-cols-[auto_1fr_auto]">
        <span className="pt-0.5 pb-1 font-hand text-[28px] leading-none font-bold sm:text-[34px]">Magnolia</span>
        <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
          <RoundBar screen={screen} rounds={rounds} bestOf={format === "firstto" ? Math.max(rounds.length + (over ? 0 : 1), n) : n} point={point} totals={totals} name={name} total={format === "total"} />
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2.5 lg:justify-self-end">
          <span className="inline-flex h-10 items-center gap-1.5 px-2 text-sm font-bold text-muted-foreground">
            <LogOut aria-hidden className="size-4" /> Leave
          </span>
          <span className="rounded-full bg-secondary px-3 py-2 font-legible text-sm font-bold">MAG-NOLI</span>
          <ThemeToggle />
        </div>
      </header>

      <h1 className="sr-only">{name}</h1>
      <main className="mt-6 grid w-full items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-3">
          <div style={glide("pp-cam-you")}>
            <Camera who="you" muted={callPaused} soundBack={soundBack} />
          </div>
          {screen === "reveal" && last && layout !== "stack" && (
            <GuessCard who="you" hzValue={last.you} target={last.target} score={last.scores[0]} won={["you", "both"].includes(point(last))} kind={kind} volume={volume} lo={lo} hi={hi} wave={wave} />
          )}
        </div>

        <div key={`${screen}-${rounds.length}`} className="cs-fade">
          {needTap && (screen === "ready" || screen === "listen" || screen === "match") ? (
            <section className={`${panel} flex flex-col items-center gap-4 p-8 text-center`}>
              <Volume2 aria-hidden className="size-10 text-primary-edge" />
              <h2 className="text-xl font-extrabold">Turn your sound on</h2>
              <p className="text-sm text-ink-soft">Your browser needs a tap before it can play the note.</p>
              <button
                type="button"
                className={button.primary}
                onClick={() => void allowSound().then(() => setNeedTap(false))}
              >
                Turn sound on
              </button>
            </section>
          ) : screen === "settings" ? (
            <SettingsScreen
              format={format}
              name={name}
              settings={settings}
              onSettings={setSettings}
              volume={volume}
              onVolume={setVolume}
              kind={kind}
              onReady={() => void allowSound().then(startRound)}
            />
          ) : screen === "ready" ? (
            <div className="flex flex-col items-center gap-3">
              <div className="grid aspect-square w-full place-items-center rounded-[22px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]">
                <span key={left ?? 0} className="cs-pop text-[9rem] leading-none font-black tabular-nums">
                  {left ?? 3}
                </span>
              </div>
              <h2 className="font-bold">Get ready to listen</h2>
            </div>
          ) : screen === "listen" ? (
            <div className="flex flex-col items-center gap-3">
              <div className="w-full [&_svg]:blur-[9px]">
                <SweepingStrings playing={player.playing} style={behind} />
              </div>
              <Countdown left={left ?? 0} total={settings.hear} key={`l${target}`} />
              <h2 className="font-bold">Listen closely</h2>
            </div>
          ) : screen === "match" ? (
            <section className={`${panel} flex flex-col items-center gap-3 p-5`}>
              <SoundPicture
                style={wave}
                pos={guessPos}
                playing={sounding}
                held={locked}
                colour={YOU_COLOUR}
                label="Your note"
                className="aspect-[3/1] w-full max-w-md"
              />
              <PitchDial
                pos={guessPos}
                disabled={locked}
                onChange={setGuessPos}
                onDrag={setDragging}
                colour={YOU_COLOUR}
                look={dialLook}
                hzText={hz(guessHz)}
                labels={dialLabels}
              />
              {left !== null && (
                <div className="w-full max-w-md">
                  <Countdown left={left} total={settings.answer!} key={`m${target}`} />
                </div>
              )}
              <button type="button" className={button.primary} disabled={locked} onClick={() => setLocked(true)}>
                {locked ? "Locked in ✓" : "Lock in"}
              </button>
              <p className="h-4 text-sm font-bold text-blue-ink">
                {alexGuess !== null ? `${PARTNER} locked in` : `${PARTNER} is matching…`}
              </p>
            </section>
          ) : screen === "reveal" && last ? (
            <Reveal r={last} point={point(last)} lo={lo} hi={hi} kind={kind} volume={volume} over={over} ready={ready} onReady={() => setReady((x) => !x)} wave={wave} dialLook={dialLook} labels={dialLabels} layout={layout} endLine={totals.you === totals.alex ? "It's a draw!" : totals.you > totals.alex ? "You win the match!" : `${PARTNER} wins the match!`} />
          ) : screen === "won" ? (
            <Won total={format === "total"} rounds={rounds} totals={totals} point={point} recap={recap} lo={lo} hi={hi} wave={wave} dialLook={dialLook} labels={dialLabels} onAgain={() => { setRounds([]); go(() => setScreen("settings")); }} />
          ) : null}
        </div>

        <div className="flex flex-col gap-3">
          <div style={glide("pp-cam-alex")}>
            <Camera who="alex" muted={callPaused} soundBack={soundBack} />
          </div>
          {screen === "reveal" && last && layout !== "stack" && (
            <GuessCard who="alex" hzValue={last.alex} target={last.target} score={last.scores[1]} won={["alex", "both"].includes(point(last))} kind={kind} volume={volume} lo={lo} hi={hi} wave={wave} />
          )}
        </div>
      </main>
    </div>
  );
}

/** The bar's middle: a pill per round and the score (Colour Match's). */
function RoundBar({
  screen,
  rounds,
  bestOf,
  point,
  totals,
  name,
  total = false,
}: {
  screen: Screen;
  rounds: Played[];
  bestOf: number;
  point: (r: Played) => string;
  totals: { you: number; alex: number };
  name: string;
  total?: boolean;
}) {
  if (screen === "settings")
    return <span className="rounded-full bg-foreground px-3 py-1 text-sm font-extrabold text-background">{name}</span>;
  const current = screen === "ready" || screen === "listen" || screen === "match" ? rounds.length : screen === "reveal" ? rounds.length - 1 : -1;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      {Array.from({ length: bestOf }, (_, i) => {
        const r = rounds[i];
        const p = r ? point(r) : null;
        return (
          <span
            key={i}
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 ${i === current ? "bg-foreground font-extrabold text-background" : "bg-secondary text-muted-foreground"}`}
          >
            <span className="opacity-60">{i + 1}</span>
            {p && p !== "none" && (
              <span className="flex -space-x-1">
                {p !== "alex" && <Dot colour={YOU_COLOUR} />}
                {p !== "you" && <Dot colour={ALEX_COLOUR} />}
              </span>
            )}
          </span>
        );
      })}
      <span className="ml-2 rounded-full bg-card px-3 py-1 font-extrabold shadow-[0_0_0_2px_var(--border)]">
        <span style={{ color: YOU_COLOUR }}>You {total ? totals.you.toFixed(1) : totals.you}</span> –{" "}
        <span style={{ color: ALEX_COLOUR }}>
          {total ? totals.alex.toFixed(1) : totals.alex} {PARTNER}
        </span>
      </span>
    </div>
  );
}

const Dot = ({ colour }: { colour: string }) => (
  <span className="size-3 shrink-0 rounded-full ring-2 ring-card" style={{ background: colour }} />
);

/** A camera, as in the room; while the call's sound is paused it says so. */
function Camera({ who, muted, soundBack = false }: { who: "you" | "alex"; muted: boolean; soundBack?: boolean }) {
  const colour = who === "you" ? YOU_COLOUR : ALEX_COLOUR;
  return (
    <figure className="halo relative aspect-[3/4] rounded-[22px] bg-card" style={{ "--person-color": colour } as React.CSSProperties}>
      <div
        className="absolute inset-0 grid place-items-center overflow-hidden rounded-[20px]"
        style={{ background: `linear-gradient(160deg, color-mix(in oklch, ${colour} 30%, var(--muted)), var(--muted))` }}
      >
        <span className="text-6xl font-black text-foreground/25">{who === "you" ? "You" : "A"}</span>
      </div>
      {(muted || soundBack) && (
        <span
          key={muted ? "off" : "on"}
          aria-label={muted ? "Call sound paused" : "Call sound back on"}
          className={`cs-pop absolute top-3 left-3 grid size-9 place-items-center rounded-full bg-[var(--on-video)] text-[var(--on-video-foreground)] ${soundBack && !muted ? "pp-fade-away" : ""}`}
        >
          {muted ? <VolumeX aria-hidden className="size-4" /> : <Volume2 aria-hidden className="size-4" />}
        </span>
      )}
      <figcaption className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--on-video)] px-3 py-1 text-sm font-bold text-[var(--on-video-foreground)]">
        <span className="size-2.5 rounded-full" style={{ background: colour }} />
        {who === "you" ? "You" : PARTNER}
      </figcaption>
    </figure>
  );
}

function SettingsScreen({
  format,
  name,
  settings,
  onSettings,
  volume,
  onVolume,
  kind,
  onReady,
}: {
  name: string;
  settings: Settings;
  onSettings: (s: Settings) => void;
  volume: number;
  onVolume: (v: number) => void;
  kind: ToneKind;
  onReady: () => void;
  format: string;
}) {
  const [testing, setTesting] = useState<Tone | null>(null);
  const test = () => {
    if (testing) {
      testing.stop();
      return setTesting(null);
    }
    void allowSound().then(() => {
      const t = playTone(kind, 440, volume);
      setTesting(t);
      setTimeout(() => {
        t.stop();
        setTesting(null);
      }, 1500);
    });
  };
  useEffect(() => testing?.setVolume(volume), [testing, volume]);
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h2 className="text-2xl font-extrabold">{name}</h2>
      <p className="max-w-sm text-center text-sm text-ink-soft">
        Hear a note for a moment, then turn the dial to find it, closest gets the point
      </p>
      <Choice title="Hear the note for" options={HEAR} mine={settings.hear} show={secs} onPick={(hear) => onSettings({ ...settings, hear })} />
      <Choice title="Time to answer" options={ANSWER} mine={settings.answer} show={secs} onPick={(answer) => onSettings({ ...settings, answer })} />
      <Choice
        title="Match"
        options={BEST}
        mine={settings.bestOf}
        show={(v) => (format === "total" ? `${v} rounds` : format === "firstto" ? `First to ${v}` : `Best of ${v}`)}
        onPick={(bestOf) => onSettings({ ...settings, bestOf })}
      />
      {/* The sound check (the owner: know what to expect before it starts; quiet to begin with). */}
      <div className="flex w-full max-w-md flex-col items-center gap-2 rounded-2xl bg-secondary p-4">
        <p className="text-sm font-bold text-ink-soft">Sound check</p>
        <div className="flex w-full items-center gap-3">
          <button
            type="button"
            onClick={test}
            aria-label={testing ? "Stop the test note" : "Play a test note"}
            className="press grid size-10 shrink-0 place-items-center rounded-full bg-card shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
          >
            {testing ? <Square className="size-4" /> : <Play className="size-4" />}
          </button>
          <VolumeX aria-hidden className="size-4 text-ink-soft" />
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            aria-label="Volume"
            onChange={(e) => onVolume(Number(e.target.value))}
            className="pp-volume h-2 flex-1 cursor-pointer appearance-none rounded-full"
            style={{ ["--v" as string]: `${volume * 100}%` }}
          />
          <Volume2 aria-hidden className="size-4 text-ink-soft" />
        </div>
        <p className="text-center text-xs text-ink-soft">
          Headphones recommended
        </p>
      </div>
      <button type="button" className={`${button.primary} w-full max-w-md`} onClick={onReady}>
        Ready
      </button>
      <p className="-mt-2 text-xs text-ink-soft">(The mockup: {PARTNER} agrees and is ready at once)</p>
    </section>
  );
}

function Choice<T extends number | null>({
  title,
  options,
  mine,
  show,
  onPick,
}: {
  title: string;
  options: readonly T[];
  mine: T;
  show: (v: T) => string;
  onPick: (v: T) => void;
}) {
  return (
    <div role="group" aria-label={title} className="flex flex-col items-center gap-2">
      <p aria-hidden className="text-sm font-bold text-ink-soft">
        {title}
      </p>
      <div className="flex flex-nowrap justify-center gap-1.5">
        {options.map((o) => {
          const m = o === mine;
          return (
            <button
              key={String(o)}
              type="button"
              aria-pressed={m}
              onClick={() => onPick(o)}
              data-mine={m || undefined}
              data-theirs={m || undefined}
              data-agreed={m || undefined}
              className={`press pick-pill relative flex shrink items-center gap-1.5 rounded-2xl bg-card px-3 py-2.5 text-sm font-bold whitespace-nowrap ${m ? "text-foreground" : "text-ink-soft hover:bg-secondary"}`}
            >
              <span className="flex items-center gap-1">
                {show(o) === "No limit" ? <InfinityIcon aria-hidden className="size-4" /> : !show(o).startsWith("Best") && !show(o).startsWith("First") && !show(o).endsWith("rounds") ? <Timer aria-hidden className="size-4" /> : null}
                {show(o)}
              </span>
              {m && (
                <span aria-hidden className="absolute top-0 right-0 flex -space-x-1">
                  <Dot colour={YOU_COLOUR} />
                  <Dot colour={ALEX_COLOUR} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="h-2" />
    </div>
  );
}

/** The one slider: low on the left, high on the right, spaced the way we hear. */
function PitchSlider({
  pos,
  onChange,
  onDrag,
  disabled,
  hzText,
}: {
  pos: number;
  onChange: (p: number) => void;
  onDrag: (d: boolean) => void;
  disabled: boolean;
  hzText: string;
}) {
  return (
    <div className="flex w-full max-w-md flex-col gap-1.5">
      <input
        type="range"
        min={0}
        max={1000}
        step={1}
        value={Math.round(pos * 1000)}
        aria-label="Pitch"
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) / 1000)}
        onPointerDown={() => onDrag(true)}
        onPointerUp={() => onDrag(false)}
        onPointerCancel={() => onDrag(false)}
        onKeyDown={() => onDrag(true)}
        onKeyUp={() => onDrag(false)}
        className="colour-bar h-9 w-full cursor-pointer appearance-none rounded-full disabled:cursor-default"
        style={{
          background: "linear-gradient(to right, #c9d8fb, #ffd43b 50%, #ffc0dc)",
          ["--here" as string]: YOU_COLOUR,
        }}
      />
      <div className="flex justify-between text-xs font-bold text-ink-soft">
        <span>Low</span>
        <span className="font-mono text-sm font-black text-foreground">{hzText}</span>
        <span>High</span>
      </div>
    </div>
  );
}

function Countdown({ left, total }: { left: number; total: number }) {
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
        <div className="countdown-drain h-full origin-left bg-primary" style={{ animationDuration: `${total}s` }} />
      </div>
      <span className="text-2xl font-black tabular-nums">{left}</span>
    </div>
  );
}

/** A small play button for a note at the reveal (nothing plays by itself: the owner). */
function PlayButton({
  f,
  kind,
  volume,
  label,
  onPlaying,
}: {
  f: number;
  kind: ToneKind;
  volume: number;
  label: string;
  onPlaying?: (on: boolean) => void;
}) {
  const [on, setOnState] = useState(false);
  const setOn = (x: boolean) => {
    setOnState(x);
    onPlaying?.(x);
  };
  const tone = useRef<Tone | null>(null);
  const toggle = () => {
    if (tone.current) {
      tone.current.stop();
      tone.current = null;
      return setOn(false);
    }
    void allowSound().then(() => {
      tone.current = playTone(kind, f, volume);
      setOn(true);
      setTimeout(() => {
        tone.current?.stop();
        tone.current = null;
        setOn(false);
      }, 1500);
    });
  };
  useEffect(() => () => tone.current?.stop(), []);
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      className="press grid size-9 shrink-0 place-items-center rounded-full bg-card shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
    >
      {on ? <Square className="size-3.5" /> : <Play className="size-3.5" />}
    </button>
  );
}

/** Someone's guess under their camera: its Hz, how far off, the score, +1 if theirs, and a play button. */
function GuessCard({
  who,
  hzValue,
  target,
  score: s,
  won,
  kind,
  volume,
  lo,
  hi,
  wave,
}: {
  who: "you" | "alex";
  hzValue: number | null;
  target: number;
  score: number;
  won: boolean;
  kind: ToneKind;
  volume: number;
  lo: number;
  hi: number;
  wave: WaveStyle;
}) {
  const colour = who === "you" ? YOU_COLOUR : ALEX_COLOUR;
  const [playing, setPlaying] = useState(false);
  return (
    <div className="pp-rise flex w-full flex-col items-center gap-2">
      {hzValue !== null ? (
        <div
          className="relative flex w-full flex-col gap-2 rounded-[22px] p-3 shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
          style={{ background: `color-mix(in oklch, ${colour} 14%, var(--card))` }}
        >
          {/* Their wave, true to their note (the owner, round 2); it moves while it plays. */}
          <SoundPicture
            style={wave}
            pos={toPos(hzValue, lo, hi)}
            playing
            held
            colour={colour}
            label={`${who === "you" ? "Your" : `${PARTNER}'s`} note`}
            className="aspect-[3/1] w-full"
          />
          {playing && <SoundOn />}
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex flex-col">
              <span className="font-mono text-lg font-black">{hz(hzValue)}</span>
              <span className="text-xs font-bold text-ink-soft">{offWords(hzValue, target)}</span>
            </div>
            <PlayButton f={hzValue} kind={kind} volume={volume} label={`Play ${who === "you" ? "your" : `${PARTNER}'s`} note`} onPlaying={setPlaying} />
          </div>
        </div>
      ) : (
        <div className="grid w-full place-items-center rounded-[22px] border-2 border-dashed border-edge py-4 text-sm font-bold text-ink-soft">
          No answer
        </div>
      )}
      <Score value={s} won={won} colour={colour} />
    </div>
  );
}

/** The reveal: the note's Hz, all three on one scale, who gets the point; nothing plays by itself. */
function Reveal({
  r,
  point,
  lo,
  hi,
  kind,
  volume,
  over,
  ready,
  onReady,
  wave,
  dialLook,
  labels,
  layout,
  endLine,
}: {
  endLine: string;
  layout: string;
  wave: WaveStyle;
  dialLook: DialLook;
  labels: Array<[number, string]>;
  r: Played;
  point: string;
  lo: number;
  hi: number;
  kind: ToneKind;
  volume: number;
  over: boolean;
  ready: boolean;
  onReady: () => void;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="flex flex-col items-center gap-3">
      <section className={`${panel} relative flex w-full flex-col items-center gap-3 p-5`}>
        {layout === "stack" ? (
          // B (round 6): the three waves, one under the other, each with its Hz and a play button; the scores count
          // up beside the guesses and the +1 pops on the closer one.
          <div className="flex w-full max-w-md flex-col gap-2.5">
            <WaveRow label="The note" f={r.target} colour={NOTE_COLOUR} lo={lo} hi={hi} kind={kind} volume={volume} wave={wave} />
            <WaveRow label="You" f={r.you} target={r.target} colour={YOU_COLOUR} lo={lo} hi={hi} kind={kind} volume={volume} wave={wave} score={r.scores[0]} won={point === "you" || point === "both"} />
            <WaveRow label={PARTNER} f={r.alex} target={r.target} colour={ALEX_COLOUR} lo={lo} hi={hi} kind={kind} volume={volume} wave={wave} score={r.scores[1]} won={point === "alex" || point === "both"} />
          </div>
        ) : (
          <>
            {/* The note's own wave, all of it (round 6), its Hz and a play button. */}
            <SoundPicture
              style={wave}
              pos={toPos(r.target, lo, hi)}
              playing
              held
              colour={NOTE_COLOUR}
              label="The note"
              className="aspect-[4/1] w-full max-w-md"
            />
            {playing && <SoundOn note />}
            <div className="flex flex-col items-center">
              <span className="text-xs font-bold text-ink-soft">The note</span>
              <div className="relative flex items-center">
                <span className="font-mono text-4xl font-black">{hz(r.target)}</span>
                {/* (Beside the Hz, level with it, without pushing the Hz off centre.) */}
                <span className="absolute left-full ml-3">
                  <PlayButton f={r.target} kind={kind} volume={volume} label="Play the note" onPlaying={setPlaying} />
                </span>
              </div>
            </div>
            {/* The dial you tuned with, dimmed, turned to the note: only where everyone landed stands out. */}
            <div className="w-full max-w-[16rem]">
              <DialFace
                dim
                look={dialLook}
                pos={toPos(r.target, lo, hi)}
                labels={labels}
                marks={[
                  ...(r.alex !== null ? [{ pos: toPos(r.alex, lo, hi), colour: ALEX_COLOUR }] : []),
                  ...(r.you !== null ? [{ pos: toPos(r.you, lo, hi), colour: YOU_COLOUR }] : []),
                  { pos: toPos(r.target, lo, hi), colour: NOTE_COLOUR, note: true },
                ]}
              />
            </div>
          </>
        )}
      </section>
      <h2 className="font-bold">
        {point === "both" ? "A tie: a point each" : point === "none" ? "Nobody gets the point" : point === "you" ? "You get the point" : `${PARTNER} gets the point`}
      </h2>
      {over ? (
        <p className="h-12 text-sm font-bold text-ink-soft">{endLine}</p>
      ) : (
        <button type="button" className={ready ? button.secondary : button.primary} onClick={onReady}>
          {ready ? "Not ready" : "Next round"}
        </button>
      )}
    </div>
  );
}

function Won({
  total = false,
  rounds,
  totals,
  point,
  onAgain,
  recap,
  lo,
  hi,
  wave,
  dialLook,
  labels,
}: {
  rounds: Played[];
  totals: { you: number; alex: number };
  point: (r: Played) => string;
  onAgain: () => void;
  recap: string;
  lo: number;
  hi: number;
  wave: WaveStyle;
  dialLook: DialLook;
  labels: Array<[number, string]>;
  total?: boolean;
}) {
  const [mine, setMine] = useState<"lobby" | "again" | null>(null);
  const chip = useMockup("chip");
  useEffect(() => {
    if (mine !== "again") return;
    const id = setTimeout(onAgain, 1600);
    return () => clearTimeout(id);
  }, [mine, onAgain]);
  const outcome = totals.you === totals.alex ? "draw" : totals.you > totals.alex ? "you" : "alex";
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h2 className="flex items-center gap-2 text-3xl font-extrabold">
        <Trophy aria-hidden className="size-8 text-primary" />
        {outcome === "draw" ? "Draw" : outcome === "you" ? "You win!" : `${PARTNER} wins!`}
      </h2>
      <p className="text-lg font-bold">
        <span style={{ color: YOU_COLOUR }}>You {total ? totals.you.toFixed(1) : totals.you}</span> –{" "}
        <span style={{ color: ALEX_COLOUR }}>
          {total ? totals.alex.toFixed(1) : totals.alex} {PARTNER}
        </span>
      </p>
      <ol aria-label="Round by round" className="flex w-full flex-col items-center gap-2">
        {chipRows(rounds.length).map((count, row, all) => {
          const from = all.slice(0, row).reduce((a, b) => a + b, 0);
          const widest = Math.max(...all);
          return (
            <li key={row} className="flex w-full justify-center gap-4">
              {rounds.slice(from, from + count).map((r, j) => {
                const i = from + j;
                const p = point(r);
                return (
            <div key={i} className="pp-rise flex flex-col items-center gap-1" style={{ animationDelay: `${i * 110}ms`, width: `calc((100% - ${widest - 1}rem) / ${Math.max(widest, 3)})`, maxWidth: all.length === 1 ? "9rem" : "7.5rem" }}>
              <span className="text-[11px] font-bold text-ink-soft">Round {i + 1}</span>
              <DialChip r={r} lo={lo} hi={hi} look={dialLook} style={chip} />
              <span className="flex w-full justify-between px-0.5">
                {(["you", "alex"] as const).map((w, k) => (
                  <span
                    key={w}
                    className={`rounded-full px-1.5 text-xs font-black tabular-nums ${p === w || p === "both" ? "bg-primary text-primary-foreground" : ""}`}
                    style={p === w || p === "both" ? undefined : { color: w === "you" ? YOU_COLOUR : ALEX_COLOUR }}
                  >
                    {r.scores[k]!.toFixed(1)}
                  </span>
                ))}
              </span>
            </div>
                );
              })}
            </li>
          );
        })}
      </ol>
      {/* The owner's pattern: Lobby lilac; Again yellow, still yellow "Not yet" once pressed. */}
      <div className="grid w-72 grid-cols-2 gap-2">
        {(["lobby", "again"] as const).map((c) => {
          const pressed = mine === c;
          return (
            <button
              key={c}
              type="button"
              aria-pressed={pressed}
              onClick={() => setMine((m) => (m === c ? null : c))}
              className={`${c === "again" ? button.primary : button.secondary} h-11 w-full min-w-0 justify-center px-3`}
            >
              {pressed ? "Not yet" : c === "lobby" ? "Lobby" : "Again"}
            </button>
          );
        })}
      </div>
      <p className="-my-1 min-h-5 text-sm text-ink-soft">{mine ? `Waiting for ${PARTNER}` : ""}</p>
      <div className="w-full [&>div]:mt-0 [&>div]:pt-3">
        <DateFeedback booth={null} />
      </div>
    </section>
  );
}

export type { ReactNode };

/**
 * A round on who won (round 5: on the dial, as the reveal): A, the little dial with the note's mark and both guesses';
 * B, the little dial and, under it, the three waves.
 */
function RoundRecap({
  r,
  style,
  lo,
  hi,
  wave,
  dialLook,
  labels,
}: {
  r: Played;
  style: string;
  lo: number;
  hi: number;
  wave: WaveStyle;
  dialLook: DialLook;
  labels: Array<[number, string]>;
}) {
  const marks = [
    ...(r.alex !== null ? [{ pos: toPos(r.alex, lo, hi), colour: ALEX_COLOUR }] : []),
    ...(r.you !== null ? [{ pos: toPos(r.you, lo, hi), colour: YOU_COLOUR }] : []),
    { pos: toPos(r.target, lo, hi), colour: NOTE_COLOUR, note: true },
  ];
  return (
    <div className="flex w-full flex-col items-center gap-1 rounded-xl bg-secondary p-1.5">
      <DialFace look={dialLook} pos={toPos(r.target, lo, hi)} marks={marks} labels={labels} />
      {style === "dial-waves" &&
        (
          [
            [r.target, NOTE_COLOUR],
            [r.you, YOU_COLOUR],
            [r.alex, ALEX_COLOUR],
          ] as const
        ).map(([f, c], k) =>
          f === null ? (
            <div key={k} className="h-4" />
          ) : (
            <div key={k} className="h-4 w-full">
              <SoundPicture bare style={wave} pos={toPos(f, lo, hi)} playing={false} held colour={c} label="" />
            </div>
          ),
        )}
      <span className="font-mono text-[10px] font-black">{hz(r.target)}</span>
    </div>
  );
}

/** Behind the blur while the note plays (round 7): the other look, sweeping up and down the range, never the note. */
function SweepingStrings({ playing, style }: { playing: boolean; style: WaveStyle }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!playing || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let f = 0;
    const start = performance.now();
    const loop = () => {
      setT((performance.now() - start) / 1000);
      f = requestAnimationFrame(loop);
    };
    f = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(f);
  }, [playing]);
  return (
    <SoundPicture
      style={style}
      // (Round 8: just the bars, bouncing as they do: their shape is already nothing like the note's strings.)
      pos={0.45}
      playing={playing}
      colour={NOTE_COLOUR}
      label="The note"
      className="pp-appear aspect-square w-full"
    />
  );
}

/** A score that counts up (0.7 s), then the +1 pops on the closer one (Colour Match's). */
function Score({ value, won, colour }: { value: number; won: boolean; colour: string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(value);
    let f = 0;
    const start = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - start) / 700);
      setShown(value * (1 - (1 - k) ** 3));
      if (k < 1) f = requestAnimationFrame(step);
    };
    f = requestAnimationFrame(step);
    return () => cancelAnimationFrame(f);
  }, [value]);
  return (
    <p className="flex items-center gap-2 text-2xl leading-none font-black tabular-nums" style={{ color: colour }}>
      {shown.toFixed(1)}
      {won && (
        <span className="cm-pop rounded-full bg-primary px-2 text-sm leading-6 text-primary-foreground" style={{ animationDelay: "700ms" }}>
          +1
        </span>
      )}
    </p>
  );
}

/** Reveal B's row: someone's wave, its Hz (and how far off), a play button, and their score. */
function WaveRow({
  label,
  f,
  target,
  colour,
  lo,
  hi,
  kind,
  volume,
  wave,
  score: s,
  won = false,
}: {
  label: string;
  f: number | null;
  target?: number;
  colour: string;
  lo: number;
  hi: number;
  kind: ToneKind;
  volume: number;
  wave: WaveStyle;
  score?: number;
  won?: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="pp-rise flex items-center gap-3 rounded-[18px] p-2 pr-3" style={{ background: `color-mix(in oklch, ${colour} 12%, var(--card))` }}>
      {f !== null ? (
        <SoundPicture style={wave} pos={toPos(f, lo, hi)} playing={playing} held colour={colour} label={label} className="aspect-[5/2] w-36 shrink-0 !rounded-[14px]" />
      ) : (
        <div className="grid aspect-[5/2] w-36 shrink-0 place-items-center rounded-[14px] border-2 border-dashed border-edge text-xs font-bold text-ink-soft">No answer</div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs font-bold" style={{ color: colour === NOTE_COLOUR ? undefined : colour }}>
          {label}
        </span>
        <span className="font-mono text-lg font-black">{f !== null ? hz(f) : "—"}</span>
        {f !== null && target !== undefined && <span className="text-xs font-bold text-ink-soft">{offWords(f, target)}</span>}
      </div>
      {s !== undefined && <Score value={s} won={won} colour={colour} />}
      {f !== null && <PlayButton f={f} kind={kind} volume={volume} label={`Play ${label === "You" ? "your" : label === "The note" ? "the" : `${label}'s`} note`} onPlaying={setPlaying} />}
    </div>
  );
}

/** At most two centred rows (Colour Match's): 2 → 2; 3 → 2, 1; 4 → 2, 2; 5 → 3, 2; 6 → 3, 3; 7 → 4, 3; 9 → 5, 4. */
function chipRows(n: number): number[] {
  if (n <= 2) return [n];
  const top = Math.ceil(n / 2);
  return [top, n - top];
}

/** The sound-on mark on a card while it plays (round 10). */
function SoundOn({ note = false }: { note?: boolean }) {
  return (
    <span aria-label="Playing" className={`cs-pop absolute ${note ? "top-3 right-3" : "top-4 right-4"} grid size-8 place-items-center rounded-full bg-[var(--on-video)] text-[var(--on-video-foreground)]`}>
      <Volume2 aria-hidden className="size-4" />
    </span>
  );
}

/**
 * Who won's round (round 12, rethought, no dial):
 *   cuts : Colour Match's chip: your half and your partner's, each with its wave standing the full height and its Hz;
 *          the round's note in the circle between them (its wave, its Hz in yellow).
 *   rows : three thin rows, the note's on top: each wave and its Hz.
 *   scale: the note's Hz in yellow, and a little line underneath with where each of you landed either side of it.
 */
function DialChip({ r, lo, hi, style }: { r: Played; lo: number; hi: number; look: DialLook; style: string }) {
  const n = (f: number | null) => (f === null ? "—" : String(Math.round(f)));
  const shell = "w-full overflow-hidden shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]";
  // The note's Hz: yellow, outlined so it reads on any background (not a pill: those are the scores).
  const yellow = (text: string, size = "text-xs") => {
    // (Drawn as SVG text, so the dark outline sits behind the yellow: it reads on any background.)
    const px = size === "text-sm" ? 14 : size === "text-xs" ? 12 : 10;
    const w = Math.ceil(text.length * px * 0.62) + 6;
    return (
      <svg width={w} height={px + 6} viewBox={`0 0 ${w} ${px + 6}`} aria-label={text} className="overflow-visible">
        <text x={w / 2} y={px + 1} textAnchor="middle" fontSize={px} fontWeight="900" fontFamily="ui-monospace, monospace" fill="var(--primary)" stroke="var(--foreground)" strokeWidth="2.6" strokeLinejoin="round" paintOrder="stroke fill">
          {text}
        </text>
      </svg>
    );
  };
  if (style === "rows")
    return (
      <div className={`${shell} flex flex-col gap-1 bg-card p-1.5`} style={{ borderRadius: "14px" }}>
        {(
          [
            [r.target, NOTE_COLOUR],
            [r.you, YOU_COLOUR],
            [r.alex, ALEX_COLOUR],
          ] as const
        ).map(([f, c], k) => (
          <div key={k} className="flex h-5 items-center gap-1 rounded-md px-1" style={{ background: `color-mix(in oklch, ${c} 14%, var(--card))` }}>
            <span className="h-full flex-1">{f !== null && <SoundPicture bare style="strings" pos={toPos(f, lo, hi)} playing={false} held colour={c} label="" />}</span>
            {k === 0 ? yellow(n(f), "text-[10px]") : <span className="font-mono text-[10px] font-black" style={{ color: c }}>{n(f)}</span>}
          </div>
        ))}
      </div>
    );
  if (style === "scale") {
    // Where each landed, an octave either side of the note.
    const at = (f: number | null) => (f === null ? null : `${Math.min(96, Math.max(4, 50 + (1200 * Math.log2(f / r.target)) / 24))}%`);
    return (
      <div className={`${shell} flex flex-col items-center gap-2 bg-card px-2 pt-2 pb-2.5`} style={{ borderRadius: "14px" }}>
        {yellow(`${n(r.target)} Hz`, "text-sm")}
        <div className="relative h-2 w-full rounded-full bg-secondary">
          <span className="absolute top-1/2 left-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary shadow-[0_0_0_1.5px_var(--foreground)]" />
          {r.you !== null && <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card" style={{ left: at(r.you)!, background: YOU_COLOUR }} />}
          {r.alex !== null && <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-card" style={{ left: at(r.alex)!, background: ALEX_COLOUR }} />}
        </div>
        <span className="flex w-full justify-between font-mono text-[10px] font-black">
          <span style={{ color: YOU_COLOUR }}>{n(r.you)}</span>
          <span style={{ color: ALEX_COLOUR }}>{n(r.alex)}</span>
        </span>
      </div>
    );
  }
  const side = (f: number | null, colour: string, right: boolean) => (
    <span className="relative h-full" style={{ background: `color-mix(in oklch, ${colour} 20%, var(--card))` }}>
      {/* The wave stands the whole height, on the outer side (the circle may cut into it). */}
      <span className={`absolute inset-y-0 ${right ? "right-[14%]" : "left-[14%]"} w-[26%]`}>
        {f !== null && <StandingWave pos={toPos(f, lo, hi)} colour={colour} />}
      </span>
      <span className={`absolute bottom-1 ${right ? "right-1.5" : "left-1.5"} rounded-full bg-card/80 px-1 font-mono text-[11px] leading-4 font-black`} style={{ color: colour }}>
        {n(f)}
      </span>
    </span>
  );
  return (
    <div className={`${shell} relative grid aspect-[4/3] grid-cols-2`} style={{ borderRadius: "12.5% / 16.7%" }}>
      {side(r.you, YOU_COLOUR, false)}
      {side(r.alex, ALEX_COLOUR, true)}
      {/* The round's note in the middle, as Colour Match's colour circle: its wave and its Hz. */}
      <span
        className="absolute top-1/2 left-1/2 grid aspect-square h-[62%] -translate-x-1/2 -translate-y-1/2 place-items-center overflow-hidden rounded-full"
        style={{ background: "color-mix(in oklch, var(--primary) 22%, var(--card))", boxShadow: "0 0 0 3px var(--card)" }}
      >
        <span className="absolute inset-y-0 left-1/2 w-[34%] -translate-x-1/2 opacity-30">
          <StandingWave pos={toPos(r.target, lo, hi)} colour="var(--primary-edge)" />
        </span>
        <span className="relative">{yellow(n(r.target), "text-sm")}</span>
      </span>
    </div>
  );
}

/** A small wave standing up (chip C, round 11): three strings, tighter for a higher note. */
function StandingWave({ pos, colour }: { pos: number; colour: string }) {
  const cycles = 2 + pos * 5;
  const line = (amp: number, phase: number) => {
    const pts: string[] = [];
    for (let y = 0; y <= 100; y += 3) {
      const x = 10 + Math.sin((y / 100) * cycles * 2 * Math.PI + phase) * amp;
      pts.push(`${y ? "L" : "M"}${x.toFixed(1)},${y}`);
    }
    return pts.join(" ");
  };
  return (
    <svg viewBox="0 0 20 100" preserveAspectRatio="none" className="size-full" aria-hidden>
      {[1, 0.6, 0.3].map((k, i) => (
        <path key={i} d={line(8 * k, i * 0.4)} fill="none" stroke={colour} strokeOpacity={1 - i * 0.3} strokeWidth={1.6 - i * 0.4} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
      ))}
    </svg>
  );
}
