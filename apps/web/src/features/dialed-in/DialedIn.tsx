"use client";

import {
  DIALED_ANSWER_SECONDS,
  FIRST_TO,
  HEAR_SECONDS,
  PITCH_HIGH_HZ,
  PITCH_LOW_HZ,
  dialToHz,
  dialedLine,
  dialedOutcome,
  dialedPhase,
  dialedTimes,
  largeTextShade,
  type BoothState,
  type DialedInState,
  type DialedSettings,
  type Role,
} from "@magnolia/shared";
import {
  Infinity as InfinityIcon,
  Play,
  Square,
  Timer,
  Trophy,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import { button, panel } from "@/components/ui/styles";
import type { Palette } from "@/features/call/CallTiles";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { realMs, roomGameNow } from "@/features/rooms/gameClock";
import { ReadyBox } from "@/features/photobooth/LayoutStep";
import { getBooth } from "@/lib/analytics";
import { DialFace, PitchDial } from "./PitchDial";
import { SoundPicture } from "./SoundPicture";
import { allowSound, keepVolume, keptVolume, playTone, soundAllowed, type Tone } from "./tone";

/**
 * Dialed In (#63 the rules, #65 the screens and the sound): carried over from the mockup (exp/perfect-pitch-mockups,
 * PerfectPitchGame.tsx), its pretend partner and local game replaced by the room's state. The room referees
 * everything (picks the note, holds the guesses, scores them); this shows the room's state, plays the sounds and
 * sends what you do. The mockup's three columns: you · the game · your partner.
 */

type Match = DialedInState;
type Played = Match["rounds"][number];
type Colours = { mine: Palette; theirs: Palette };

/** The note itself: Magnolia's yellow (the owner, round 5: not gold). */
const NOTE_COLOUR = "var(--primary)";
/**
 * The pitches written round the dial, evenly spaced to the ear (round 6, the owner: "200 to 300 seems so much bigger
 * than 300 to 400"): 150 × 8^(k/6), rounded to the nearest 10.
 */
const DIAL_LABELS: Array<[number, string]> = Array.from({ length: 7 }, (_, k) => [
  k / 6,
  String(Math.round((150 * Math.pow(8, k / 6)) / 10) * 10),
]);
/** P11: a moment of quiet as the matching starts, so your note coming in doesn't tell you if you're above or below. */
const QUIET_MS = 900;
/** P10, the sound check's test note, and each play button's note at the reveal. */
const TEST_HZ = 440;
const PLAY_MS = 1500;
/** P11: the speaker badge at the reveal, then it fades (the mockup's 1.8 s). */
const SOUND_BACK_MS = 1800;
/** P6: the deciding round's reveal stays this long, then who won. */
const DECIDING_MS = 3000;
/** A lock-in the room never confirms: Lock in comes back (as Colour Match, #57 review H1). */
const UNCONFIRMED_MS = 2000;

const secs = (v: number | null) => (v === null ? "No limit" : `${v}s`);
const hz = (f: number) => `${Math.round(f).toLocaleString()} Hz`;
const other = (r: Role): Role => (r === "host" ? "guest" : "host");
const seat = (r: Role): 0 | 1 => (r === "host" ? 0 : 1);
const toPos = (f: number) => Math.log(f / PITCH_LOW_HZ) / Math.log(PITCH_HIGH_HZ / PITCH_LOW_HZ);
/** What the dial shows as a guess the room keeps: the whole Hz shown (#65), never past the dial's ends. */
const guessOf = (pos: number) =>
  Math.min(PITCH_HIGH_HZ, Math.max(PITCH_LOW_HZ, Math.round(dialToHz(pos))));

/** P11: from the 3-2-1 until the reveal, each browser stops playing the other's voice. */
export function callQuiet(b: BoothState): boolean {
  return b.step === "dialed-in" && b.dialedIn?.screen === "round";
}

/** A score in someone's colour, readable on white (as Colour Match: see .cm-score in globals.css). */
function scoreColour(p: Palette): CSSProperties {
  return {
    ["--cm-score-light" as string]: largeTextShade(p),
    ["--cm-score-dark" as string]: p.colour,
  };
}

/** The room's clock, read on every render, ticking 10 times a second while something counts down (Colour Match's). */
function useRoomNow(clockOffset: number, ticking: boolean): number {
  const subscribe = useCallback(
    (changed: () => void) => {
      if (!ticking) return () => {};
      const t = setInterval(changed, 100);
      return () => clearInterval(t);
    },
    [ticking],
  );
  const tenths = useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / 100),
    () => 0,
  );
  // (#75 P3: on the room's game clock; at real speed, this browser's tenth plus the offset. The tick stays a real tenth: at 8× a
  // tick is 0.8 s of game time, so a fast-clock test of time's up with a guess moved would miss the room's 1 s grace:
  // that's tested at real speed.)
  return roomGameNow(clockOffset, tenths * 100);
}

function useMotion(): boolean {
  const subscribe = useCallback((changed: () => void) => {
    const q = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    q?.addEventListener?.("change", changed);
    return () => q?.removeEventListener?.("change", changed);
  }, []);
  return useSyncExternalStore(
    subscribe,
    () => !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

/** P10: one volume for every sound in the game, quiet to begin with, kept in this browser. */
function useVolume() {
  const [v, setV] = useState(keptVolume);
  const set = (x: number) => {
    setV(x);
    keepVolume(x);
  };
  return [v, set] as const;
}

/** One tone at a time: starts, glides, stops; follows the volume (the mockup's useTonePlayer). */
function useTonePlayer(volume: number) {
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
      tone.current = playTone(f, volume);
      setPlaying(true);
    },
    [volume],
  );
  useEffect(() => {
    tone.current?.setVolume(volume);
  }, [volume]);
  useEffect(
    () => () => {
      tone.current?.stop();
    },
    [],
  );
  return useMemo(() => ({ play, stop, playing }), [play, stop, playing]);
}

export interface DialedInProps {
  booth: BoothState;
  you: Role;
  myName: string;
  partnerName: string;
  /** Your partner is here (P8: the round waits while they're away). */
  present: boolean;
  clockOffset: number;
  colours: Colours;
  cameras: { you: ReactNode; partner: ReactNode };
  headingRef?: Ref<HTMLHeadingElement>;
  onSettings: (s: DialedSettings) => void;
  /** Ready on the settings screen, or Next round. */
  onReady: (ready: boolean) => void;
  /** False when it couldn't be sent (no connection): nothing changes on screen. */
  onLock: (round: number, guess: number | null) => boolean;
  onEnd: (choice: "again" | "lobby", ready: boolean) => void;
}

/** P6: the deciding round's reveal stays 3 s, then who won. One key per finished match. */
function useWinnerShown(m: Match | null): boolean {
  const endKey = m?.screen === "end" ? m.rounds.map((r) => r.target).join() : null;
  const [shownFor, setShownFor] = useState<string | null>(null);
  useEffect(() => {
    if (endKey === null) return;
    const t = setTimeout(() => setShownFor(endKey), realMs(DECIDING_MS));
    return () => clearTimeout(t);
  }, [endKey]);
  return endKey !== null && shownFor === endKey;
}

/** Which screen is showing (each fades up as it comes in, Suit Yourself's way: the middle's key). */
type Screen = "settings" | "ready" | "listen" | "match" | "reveal" | "won";

export function DialedIn(fromRoom: DialedInProps) {
  const m = fromRoom.booth.dialedIn;
  if (!m) return null;
  // (Your partner's name as the room keeps it, if this page hasn't seen them yet.)
  const partnerName = fromRoom.partnerName || fromRoom.booth.names[other(fromRoom.you)] || "";
  return <Screens {...fromRoom} partnerName={partnerName} m={m} />;
}

function Screens(props: DialedInProps & { m: Match }) {
  const { m, you, present, clockOffset, cameras, headingRef } = props;
  const partner = other(you);
  const winnerShown = useWinnerShown(m);
  const [volume, setVolume] = useVolume();
  const round = m.round;
  const paused = !!round && (round.pausedAt !== null || !present);
  const now = useRoomNow(clockOffset, m.screen === "round" && !paused);
  const phase = round && m.screen === "round" ? dialedPhase(round, m.settings, now).phase : null;
  // P10: the browser hasn't allowed sound yet: "Turn your sound on" instead of a silent note.
  const [needTap, setNeedTap] = useState(() => !soundAllowed());
  const screen: Screen =
    m.screen === "settings"
      ? "settings"
      : m.screen === "round"
        ? (phase ?? "ready")
        : m.screen === "end" && winnerShown
          ? "won"
          : "reveal";
  const revealing = screen === "reveal" && m.rounds.length > 0;
  const last = m.rounds.at(-1);
  const callPaused = screen === "ready" || screen === "listen" || screen === "match";
  // At the reveal, the sound icon shows on each camera for a moment (round 8), then goes.
  const [soundBack, setSoundBack] = useState(false);
  useEffect(() => {
    if (screen !== "reveal") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSoundBack(true);
    const id = setTimeout(() => setSoundBack(false), SOUND_BACK_MS);
    return () => clearTimeout(id);
  }, [screen]);

  const middle =
    needTap && callPaused ? (
      <section className={`${panel} flex flex-col items-center gap-4 p-8 text-center`}>
        <Volume2 aria-hidden className="size-10 text-primary-edge" />
        <h2 ref={headingRef} tabIndex={-1} className="text-xl font-extrabold outline-none">
          Turn your sound on
        </h2>
        <p className="text-sm text-ink-soft">
          Your browser needs a tap before it can play the note.
        </p>
        <button
          type="button"
          className={button.primary}
          onClick={() => void allowSound().then(() => setNeedTap(false))}
        >
          Turn sound on
        </button>
      </section>
    ) : screen === "settings" ? (
      <Settings
        {...props}
        volume={volume}
        onVolume={setVolume}
        onSoundAllowed={() => setNeedTap(false)}
      />
    ) : (screen === "ready" || screen === "listen" || screen === "match") && round ? (
      <PlayRound {...props} now={now} paused={paused} volume={volume} screen={screen} />
    ) : screen === "won" ? (
      <Won {...props} />
    ) : last ? (
      <Reveal {...props} r={last} volume={volume} />
    ) : null;

  return (
    <main
      data-testid="dialed-in"
      className="mt-6 grid w-full items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)]"
    >
      <div className="order-2 flex flex-col gap-3 lg:order-1">
        <Camera testId="di-camera-you" muted={callPaused} soundBack={soundBack}>
          {cameras.you}
        </Camera>
        {revealing && last && <GuessCard {...props} r={last} role={you} volume={volume} />}
      </div>
      <div
        key={`${screen}-${m.rounds.length}`}
        data-testid="di-middle"
        className="cs-fade order-1 lg:order-2"
      >
        {middle}
      </div>
      <div className="order-3 flex flex-col gap-3">
        <Camera testId="di-camera-partner" muted={callPaused} soundBack={soundBack}>
          {cameras.partner}
        </Camera>
        {revealing && last && <GuessCard {...props} r={last} role={partner} volume={volume} />}
      </div>
    </main>
  );
}

/** A camera that keeps its shape; while the call's sound is paused it says so (P11). */
function Camera({
  testId,
  muted,
  soundBack,
  children,
}: {
  testId: string;
  muted: boolean;
  soundBack: boolean;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className="di-camera relative aspect-[3/4] w-full">
      {children}
      {(muted || soundBack) && (
        <span
          key={muted ? "off" : "on"}
          role="img"
          aria-label={muted ? "Call sound paused" : "Call sound back on"}
          className={`di-sound-badge cs-pop absolute top-3 left-3 z-30 grid size-9 place-items-center rounded-full bg-[var(--on-video)] text-[var(--on-video-foreground)] shadow-[0_0_0_1.5px_var(--border)] ${soundBack && !muted ? "pp-fade-away" : ""}`}
        >
          {muted ? (
            <VolumeX aria-hidden className="size-4" />
          ) : (
            <Volume2 aria-hidden className="size-4" />
          )}
        </span>
      )}
    </div>
  );
}

// --- Settings (P1) and the sound check (P10) ---

function Settings({
  m,
  booth,
  you,
  partnerName,
  present,
  colours,
  headingRef,
  onSettings,
  onReady,
  volume,
  onVolume,
  onSoundAllowed,
}: DialedInProps & {
  m: Match;
  volume: number;
  onVolume: (v: number) => void;
  onSoundAllowed: () => void;
}) {
  const partner = other(you);
  const mine = m.picks[you];
  const theirs = m.picks[partner];
  const who = partnerName || "Your partner";
  const agree =
    mine.hear === theirs.hear && mine.answer === theirs.answer && mine.firstTo === theirs.firstTo;
  const pick = (change: Partial<DialedSettings>) => onSettings({ ...mine, ...change });
  // (The mockup's 8 px under each setting; "{Partner} wants…" sits over the gap below it, so nothing moves.)
  const wants = (on: boolean, text: string, change: Partial<DialedSettings>) => (
    <div className="relative h-2 w-full">
      {on && present && (
        <button
          type="button"
          onClick={() => pick(change)}
          className="absolute top-0 left-1/2 -translate-x-1/2 rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap hover:underline"
          style={{ background: colours.theirs.tint, color: colours.theirs.ink }}
        >
          {who} wants {text}
        </button>
      )}
    </div>
  );
  const [testing, setTesting] = useState<Tone | null>(null);
  const testTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // (The note now, for stopping it when this screen goes: the match starting mid-test, the code review's H.)
  const testTone = useRef<Tone | null>(null);
  const starting = useRef(false);
  const test = () => {
    if (testing) {
      testing.stop();
      testTone.current = null;
      if (testTimer.current) clearTimeout(testTimer.current);
      return setTesting(null);
    }
    // (One start at a time: two quick taps can't leave a note nobody can stop.)
    if (starting.current) return;
    starting.current = true;
    void allowSound().then(() => {
      starting.current = false;
      onSoundAllowed();
      const t = playTone(TEST_HZ, volume);
      testTone.current = t;
      setTesting(t);
      testTimer.current = setTimeout(() => {
        t.stop();
        setTesting(null);
      }, PLAY_MS);
    });
  };
  useEffect(() => {
    testing?.setVolume(volume);
  }, [testing, volume]);
  useEffect(
    () => () => {
      testTone.current?.stop();
      if (testTimer.current) clearTimeout(testTimer.current);
    },
    [],
  );
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-extrabold outline-none">
        Dialed In
      </h1>
      <p className="max-w-sm text-center text-sm text-ink-soft">
        Hear a note for a moment, then adjust the dial to match the tone, closest gets the point
      </p>
      <Choice
        title="Hear the note for"
        options={HEAR_SECONDS}
        mine={mine.hear}
        theirs={present ? theirs.hear : undefined}
        show={secs}
        onPick={(hear) => pick({ hear })}
        colours={colours}
        help={wants(mine.hear !== theirs.hear, secs(theirs.hear), { hear: theirs.hear })}
      />
      <Choice
        title="Time to answer"
        options={DIALED_ANSWER_SECONDS}
        mine={mine.answer}
        theirs={present ? theirs.answer : undefined}
        show={secs}
        onPick={(answer) => pick({ answer })}
        colours={colours}
        help={wants(
          mine.answer !== theirs.answer,
          theirs.answer === null ? "no limit" : secs(theirs.answer),
          { answer: theirs.answer },
        )}
      />
      <Choice
        title="Match"
        options={FIRST_TO}
        mine={mine.firstTo}
        theirs={present ? theirs.firstTo : undefined}
        show={(v) => `First to ${v}`}
        onPick={(firstTo) => pick({ firstTo })}
        colours={colours}
        help={wants(mine.firstTo !== theirs.firstTo, `first to ${theirs.firstTo}`, {
          firstTo: theirs.firstTo,
        })}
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
        <p className="text-center text-xs text-ink-soft">Headphones recommended</p>
      </div>
      {/* The photobooth's Ready; until you agree it can't be pressed and says why (as Colour Match). */}
      <ReadyBox
        you={you}
        ready={booth.ready}
        partnerName={partnerName}
        onReady={(r) => {
          // (Ready is a tap: the browser allows sound from here, so the note can play.)
          void allowSound().then(onSoundAllowed);
          onReady(r);
        }}
        disabled={!agree || !present}
        // (The mockup's Ready: as wide as the sound check.)
        buttonClass="w-full max-w-md"
        note={
          !present
            ? `Waiting for ${who} to come back`
            : !agree
              ? "Pick the same settings to start"
              : undefined
        }
      />
    </section>
  );
}

function Choice<T extends number | null>({
  title,
  options,
  mine,
  theirs,
  show,
  onPick,
  colours,
  help,
}: {
  title: string;
  options: readonly T[];
  mine: T;
  /** undefined: your partner isn't here (null is a real choice: no limit). */
  theirs: T | undefined;
  show: (v: T) => string;
  onPick: (v: T) => void;
  colours: Colours;
  help: ReactNode;
}) {
  return (
    <div role="group" aria-label={title} className="flex flex-col items-center gap-2">
      <p aria-hidden className="text-sm font-bold text-ink-soft">
        {title}
      </p>
      <div className="flex flex-nowrap justify-center gap-1.5">
        {options.map((o) => {
          const m = o === mine;
          const t = theirs !== undefined && o === theirs;
          const label = show(o);
          return (
            <button
              key={String(o)}
              type="button"
              aria-pressed={m}
              onClick={() => !m && onPick(o)}
              data-mine={m || undefined}
              data-theirs={t || undefined}
              data-agreed={(m && t) || undefined}
              className={`press pick-pill relative flex shrink items-center gap-1.5 rounded-2xl bg-card px-3 py-2.5 text-sm font-bold whitespace-nowrap ${m ? "text-foreground" : "text-ink-soft hover:bg-secondary"}`}
            >
              <span className="flex items-center gap-1">
                {label === "No limit" ? (
                  <InfinityIcon aria-hidden className="size-4" />
                ) : label.startsWith("First") ? (
                  // (The owner: a trophy, what you need to win.)
                  <Trophy aria-hidden className="size-4" />
                ) : (
                  <Timer aria-hidden className="size-4" />
                )}
                {label}
              </span>
              {(m || t) && (
                <span aria-hidden className="absolute top-0 right-0 flex -space-x-1">
                  {m && <Dot colour={colours.mine.colour} />}
                  {t && <Dot colour={colours.theirs.colour} />}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {help}
    </div>
  );
}

const Dot = ({ colour }: { colour: string }) => (
  <span className="size-3 shrink-0 rounded-full ring-2 ring-card" style={{ background: colour }} />
);

// --- A round: get ready, listen (P2, P9), match (P3, P11) ---

function PlayRound({
  m,
  you,
  present,
  partnerName,
  colours,
  headingRef,
  onLock,
  clockOffset,
  now,
  paused,
  volume,
  screen,
}: DialedInProps & {
  m: Match;
  now: number;
  paused: boolean;
  volume: number;
  screen: "ready" | "listen" | "match";
}) {
  const round = m.round!;
  const index = m.rounds.length;
  const times = dialedTimes(round, m.settings);
  const at = round.pausedAt ?? now;
  // (The bar stands still while the round does: the room's pause, or your partner away before it says so.)
  const stillAt = round.pausedAt ?? (present ? null : now);
  const player = useTonePlayer(volume);
  const who = partnerName || "Your partner";
  const status = !present
    ? `Waiting for ${who} to come back`
    : round.locked[other(you)]
      ? `${who} locked in`
      : `${who} is matching…`;

  // Listening: the note plays until the room's clock says it stops. Back mid-note: only what's left (P11).
  const listening = screen === "listen" && !paused;
  const target = round.target;
  useEffect(() => {
    if (!listening) return;
    player.play(target);
    // (On the room's clock: this browser's plus the offset, the code review's M.)
    // (#75 P3: game time left, as real time.)
    const id = setTimeout(
      player.stop,
      realMs(Math.max(0, times.listenEnds - roomGameNow(clockOffset))),
    );
    return () => {
      clearTimeout(id);
      player.stop();
    };
    // (The room's clock as when it started: it's the end time that matters, not each tick.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening, target, times.listenEnds, clockOffset]);

  // Your dial: somewhere random each round (between 15% and 85% of the way round, chosen here).
  const [pos, setPos] = useState(() => 0.15 + Math.random() * 0.7);
  const [touched, setTouched] = useState(false);
  const [sent, setSent] = useState(false);
  const locked = round.locked[you] || sent;
  const lock = (g: number | null) => {
    if (locked) return;
    if (onLock(index, g)) setSent(true);
  };
  useEffect(() => {
    if (!sent || round.locked[you]) return;
    const t = setTimeout(() => setSent(false), UNCONFIRMED_MS);
    return () => clearTimeout(t);
  }, [sent, round.locked, you]);
  const own = round.guesses[you];
  const shownPos = locked && own !== null ? toPos(own) : pos;
  const guessHz = guessOf(shownPos);

  // Matching: 0.9 s of quiet, then your guess plays the whole time, gliding as you turn, until you lock in (P11).
  const sounding = screen === "match" && !locked && !paused && at >= times.listenEnds + QUIET_MS;
  useEffect(() => {
    if (sounding) player.play(guessHz);
    else if (screen === "match") player.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sounding, guessHz]);

  // Time's up: what the dial shows is locked in for you; never moved: no answer. Not while it stands still.
  const lockRef = useRef(lock);
  useEffect(() => {
    lockRef.current = lock;
  });
  const timeUp = screen === "match" && times.endsAt !== null && !paused && now >= times.endsAt;
  const fired = useRef(false);
  useEffect(() => {
    if (!timeUp || fired.current) return;
    fired.current = true;
    lockRef.current(touched ? guessOf(pos) : null);
  }, [timeUp]); // eslint-disable-line react-hooks/exhaustive-deps

  if (screen === "ready") {
    const left = Math.min(3, Math.max(1, Math.ceil((times.readyEnds - at) / 1000)));
    return (
      <div className="flex flex-col items-center gap-3">
        <div className="grid aspect-square w-full place-items-center rounded-[22px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]">
          <span
            key={left}
            data-testid="get-ready"
            className="cs-pop text-[9rem] leading-none font-black tabular-nums"
          >
            {left}
          </span>
        </div>
        <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">
          Get ready to listen
        </h2>
        {!present && <p className="text-sm font-bold text-blue-ink">{status}</p>}
      </div>
    );
  }
  if (screen === "listen") {
    const left = Math.max(0, Math.ceil((times.listenEnds - at) / 1000));
    return (
      <div className="flex flex-col items-center gap-3">
        <div data-testid="listen-bars" className="w-full [&_svg]:blur-[9px]">
          {/* Behind the blur (round 8): just the bars, bouncing; never the note's own picture. */}
          <SoundPicture
            style="bars"
            pos={0.45}
            playing={player.playing}
            colour={NOTE_COLOUR}
            label="The note"
            className="pp-appear aspect-square w-full"
          />
        </div>
        <Countdown
          left={left}
          total={m.settings.hear}
          from={times.readyEnds}
          now={now}
          pausedAt={stillAt}
        />
        <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">
          Listen closely
        </h2>
        {!present && <p className="text-sm font-bold text-blue-ink">{status}</p>}
      </div>
    );
  }
  const left = times.endsAt === null ? null : Math.max(0, Math.ceil((times.endsAt - at) / 1000));
  return (
    <section className={`${panel} flex flex-col items-center gap-3 p-5`}>
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        Match it
      </h2>
      <SoundPicture
        style="strings"
        pos={shownPos}
        // (The owner: after Lock in the sound stops, but the strings keep moving.)
        playing={sounding || locked}
        held={locked}
        colour={colours.mine.colour}
        label="Your note"
        className="aspect-[3/1] w-full max-w-md"
      />
      <PitchDial
        pos={shownPos}
        disabled={locked}
        onChange={(p) => {
          setTouched(true);
          setPos(p);
        }}
        colour={colours.mine.colour}
        hzText={hz(guessHz)}
        labels={DIAL_LABELS}
      />
      {left !== null && (
        <div className="w-full max-w-md">
          <Countdown
            left={left}
            total={m.settings.answer!}
            from={times.listenEnds}
            now={now}
            pausedAt={stillAt}
          />
        </div>
      )}
      <button
        type="button"
        className={button.primary}
        disabled={locked}
        onClick={() => lock(guessHz)}
      >
        {locked ? "Locked in ✓" : "Lock in"}
      </button>
      <p className="h-4 text-sm font-bold text-blue-ink">{status}</p>
    </section>
  );
}

/** The time left: the seconds, and the yellow bar draining smoothly, standing still while the round does. */
function Countdown({
  left,
  total,
  from,
  now,
  pausedAt,
}: {
  left: number;
  total: number;
  from: number;
  now: number;
  pausedAt: number | null;
}) {
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <div aria-hidden className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
        <Drain
          key={`${from}:${pausedAt}`}
          total={total}
          from={from}
          now={now}
          pausedAt={pausedAt}
        />
      </div>
      <span data-testid="countdown" className="text-2xl font-black tabular-nums">
        {left}
      </span>
    </div>
  );
}

function Drain({
  total,
  from,
  now,
  pausedAt,
}: {
  total: number;
  from: number;
  now: number;
  pausedAt: number | null;
}) {
  // (Worked out once, when it starts or stops: the browser draws the rest.)
  // (#75 P3: game seconds, drawn in real ones.)
  const [elapsed] = useState(() => realMs(Math.max(0, ((pausedAt ?? now) - from) / 1000)));
  return (
    <div
      data-testid="countdown-bar"
      className="countdown-drain h-full origin-left bg-primary"
      style={{
        animationDuration: `${realMs(total)}s`,
        animationDelay: `-${elapsed}s`,
        animationPlayState: pausedAt !== null ? "paused" : "running",
      }}
    />
  );
}

// --- The reveal (P4, P5, P14) ---

/** A small play button for a note at the reveal (nothing plays by itself: the owner). */
function PlayButton({
  f,
  volume,
  label,
  onPlaying,
}: {
  f: number;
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
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const starting = useRef(false);
  const toggle = () => {
    if (tone.current) {
      tone.current.stop();
      tone.current = null;
      if (timer.current) clearTimeout(timer.current);
      return setOn(false);
    }
    // (One start at a time: two quick taps can't leave a note nobody can stop.)
    if (starting.current) return;
    starting.current = true;
    void allowSound().then(() => {
      starting.current = false;
      tone.current = playTone(f, volume);
      setOn(true);
      timer.current = setTimeout(() => {
        tone.current?.stop();
        tone.current = null;
        setOn(false);
      }, PLAY_MS);
    });
  };
  useEffect(
    () => () => {
      tone.current?.stop();
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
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

/** The sound-on mark on a card while it plays (round 10). */
function SoundOn({ note = false }: { note?: boolean }) {
  return (
    <span
      aria-label="Playing"
      className={`cs-pop absolute ${note ? "top-3 right-3" : "top-4 right-4"} grid size-8 place-items-center rounded-full bg-[var(--on-video)] text-[var(--on-video-foreground)]`}
    >
      <Volume2 aria-hidden className="size-4" />
    </span>
  );
}

/** A score that counts up (0.7 s), then the +1 pops on the closer one (the mockup's Score). */
function Score({ value, won, palette }: { value: number; won: boolean; palette: Palette }) {
  const moving = useMotion();
  const [shown, setShown] = useState(moving ? 0 : value);
  useEffect(() => {
    if (!moving) return;
    let f = 0;
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / 700);
      setShown(value * (1 - (1 - k) ** 3));
      if (k < 1) f = requestAnimationFrame(step);
    };
    f = requestAnimationFrame(step);
    return () => cancelAnimationFrame(f);
  }, [value, moving]);
  return (
    <p
      className="cm-score flex items-center gap-2 text-2xl leading-none font-black tabular-nums"
      style={scoreColour(palette)}
    >
      {/* (data-final: the score it's counting up to, for the browser tests to compare screens: #75 P7.) */}
      <span data-final={value.toFixed(1)}>{(moving ? shown : value).toFixed(1)}</span>
      {won && (
        <span
          className={`rounded-full bg-primary px-2 text-sm leading-6 text-primary-foreground ${moving ? "cm-pop" : ""}`}
          style={moving ? { animationDelay: "700ms" } : undefined}
        >
          +1
        </span>
      )}
    </p>
  );
}

/** Someone's guess under their camera: their strings, Hz, a line, a play button, the score, +1 if theirs. */
/** How far off, in whole Hz, beside a guess at the reveal (the owner): "+10", "−10", "±0". Gold, quieter than the note. */
function Off({ guess, note }: { guess: number; note: number }) {
  const d = Math.round(guess) - Math.round(note);
  const n = Math.abs(d).toLocaleString();
  return (
    <span className="font-mono text-sm font-bold text-[var(--pp-gold-ink)]">
      <span aria-hidden data-testid="off">
        {d > 0 ? `+${n}` : d < 0 ? `−${n}` : "±0"}
      </span>
      <span className="sr-only">
        {d === 0 ? "On the note" : `${n} Hz ${d > 0 ? "above" : "below"} the note`}
      </span>
    </span>
  );
}

function GuessCard({
  m,
  r,
  role,
  you,
  partnerName,
  colours,
  volume,
}: DialedInProps & { m: Match; r: Played; role: Role; volume: number }) {
  const moving = useMotion();
  const palette = role === you ? colours.mine : colours.theirs;
  const colour = palette.colour;
  const g = r.guesses[role];
  const won = r.point === role || r.point === "both";
  const whose = role === you ? "Your" : `${partnerName || "Your partner"}'s`;
  const [playing, setPlaying] = useState(false);
  return (
    <div
      data-testid={`guess-${role}`}
      className={`flex w-full flex-col items-center gap-2 ${moving ? "pp-rise" : ""}`}
    >
      {g !== null ? (
        <div
          className="relative flex w-full flex-col gap-2 rounded-[22px] p-3 shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
          style={{ background: `color-mix(in oklch, ${colour} 14%, var(--card))` }}
        >
          {/* Their strings, true to their note (the owner, round 2). */}
          <SoundPicture
            style="strings"
            pos={toPos(g)}
            playing
            held
            colour={colour}
            label={`${whose} note`}
            className="aspect-[3/1] w-full"
          />
          {playing && <SoundOn />}
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex flex-col">
              <span className="flex items-baseline gap-2">
                <span className="font-mono text-lg font-black">{hz(g)}</span>
                <Off guess={g} note={r.target} />
              </span>
              <span className="text-xs font-bold text-ink-soft">
                {dialedLine(r.scores[role], seat(role), m.rounds.length - 1, m.rounds[0]!.target)}
              </span>
            </div>
            <PlayButton
              f={g}
              volume={volume}
              label={`Play ${role === you ? "your" : `${partnerName || "your partner"}'s`} note`}
              onPlaying={setPlaying}
            />
          </div>
        </div>
      ) : (
        <div className="grid w-full place-items-center rounded-[22px] border-2 border-dashed border-edge py-4 text-sm font-bold text-ink-soft">
          No answer
        </div>
      )}
      <Score value={r.scores[role]} won={won} palette={palette} />
    </div>
  );
}

/** "You get the point" for you; your partner by name ("Sam gets the point", or "Your partner gets the point"). */
function pointText(p: Played["point"], you: Role, partnerName: string): string {
  if (p === "both") return "A tie: a point each";
  if (p === "none") return "Nobody gets the point";
  return p === you ? "You get the point" : `${partnerName || "Your partner"} gets the point`;
}

function matchLine(m: Match, you: Role, partnerName: string): string {
  const o = dialedOutcome(
    m.rounds.map((r) => r.point),
    m.settings.firstTo,
  );
  if (o === you) return "You win the match!";
  return o === "host" || o === "guest"
    ? `${partnerName || "Your partner"} wins the match!`
    : "It's a draw!";
}

/** The reveal: the note's Hz, the dial turned to it with everyone's arrows, who gets the point. */
function Reveal({
  m,
  r,
  you,
  partnerName,
  booth,
  colours,
  headingRef,
  onReady,
  volume,
}: DialedInProps & { m: Match; r: Played; volume: number }) {
  const [playing, setPlaying] = useState(false);
  const partner = other(you);
  const mark = (role: Role) =>
    r.guesses[role] === null
      ? []
      : [
          {
            pos: toPos(r.guesses[role]!),
            colour: role === you ? colours.mine.colour : colours.theirs.colour,
          },
        ];
  return (
    <div className="flex flex-col items-center gap-3">
      <section className={`${panel} relative flex w-full flex-col items-center gap-3 p-5`}>
        {/* The note's own strings, all of it (round 6), its Hz and a play button. */}
        <SoundPicture
          style="strings"
          pos={toPos(r.target)}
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
              <PlayButton
                f={r.target}
                volume={volume}
                label="Play the note"
                onPlaying={setPlaying}
              />
            </span>
          </div>
        </div>
        {/* The dial you tuned with, dimmed, turned to the note: only where everyone landed stands out. */}
        <div className="w-full max-w-[16rem]">
          <DialFace
            dim
            pos={toPos(r.target)}
            labels={DIAL_LABELS}
            marks={[
              ...mark(partner),
              ...mark(you),
              { pos: toPos(r.target), colour: NOTE_COLOUR, note: true },
            ]}
          />
        </div>
      </section>
      <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">
        {pointText(r.point, you, partnerName)}
      </h2>
      {m.screen === "reveal" ? (
        // The mockup's own Next round ("Not ready" once pressed); your partner's Ready said under it, taking no
        // room (the mockup's pretend partner had nothing to say).
        <div className="relative flex flex-col items-center">
          <button
            type="button"
            className={booth.ready[you] ? button.secondary : button.primary}
            onClick={() => onReady(!booth.ready[you])}
          >
            {booth.ready[you] ? "Not ready" : "Next round"}
          </button>
          <p className="absolute top-full mt-1.5 text-sm whitespace-nowrap text-ink-soft">
            {booth.ready[partner]
              ? `${partnerName || "Your partner"} is ready`
              : booth.ready[you]
                ? `Waiting for ${partnerName || "your partner"}`
                : ""}
          </p>
        </div>
      ) : (
        // The deciding round (P6): who won, where Next round would be; then the winner screen.
        <p className="h-12 text-sm font-bold text-ink-soft">{matchLine(m, you, partnerName)}</p>
      )}
    </div>
  );
}

// --- Who won (P6, P7) ---

/** At most two centred rows (Colour Match's): 2 → 2; 3 → 2, 1; 4 → 2, 2; 5 → 3, 2; 9 → 5, 4. */
function cardRows(n: number): number[] {
  if (n <= 2) return [n];
  const top = Math.ceil(n / 2);
  return [top, n - top];
}

function totalsOf(m: Match) {
  let host = 0;
  let guest = 0;
  for (const r of m.rounds) {
    if (r.point === "host" || r.point === "both") host++;
    if (r.point === "guest" || r.point === "both") guest++;
  }
  return { host, guest };
}

function Won({
  m,
  you,
  partnerName,
  booth,
  colours,
  headingRef,
  onEnd,
}: DialedInProps & { m: Match }) {
  const moving = useMotion();
  const partner = other(you);
  const totals = totalsOf(m);
  const outcome = dialedOutcome(
    m.rounds.map((r) => r.point),
    m.settings.firstTo,
  );
  const rows = cardRows(m.rounds.length);
  const widest = Math.max(...rows);
  const mineReady = booth.ready[you];
  const choice = booth.choice;
  const them = partnerName || "Partner";
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="flex items-center gap-2 text-3xl font-extrabold outline-none"
      >
        <Trophy aria-hidden className="size-8 text-primary" />
        {outcome === you
          ? "You win!"
          : outcome === partner
            ? `${partnerName || "Your partner"} wins!`
            : "Draw"}
      </h1>
      <p data-testid="totals" className="text-lg font-bold">
        <span className="cm-score" style={scoreColour(colours.mine)}>
          {`You ${totals[you]}`}
        </span>
        {" – "}
        <span className="cm-score" style={scoreColour(colours.theirs)}>
          {`${totals[partner]} ${them}`}
        </span>
      </p>
      <ol aria-label="Round by round" className="flex w-full flex-col items-center gap-2">
        {rows.map((count, row) => {
          const from = rows.slice(0, row).reduce((a, b) => a + b, 0);
          return (
            <li key={row} data-testid="card-row" className="flex w-full justify-center gap-4">
              {m.rounds.slice(from, from + count).map((r, j) => {
                const i = from + j;
                const won = (role: Role) => r.point === role || r.point === "both";
                return (
                  <div
                    key={i}
                    data-testid="round-card"
                    className={`flex flex-col items-center gap-1 ${moving ? "pp-rise" : ""}`}
                    style={{
                      ...(moving ? { animationDelay: `${i * 110}ms` } : {}),
                      width: `calc((100% - ${widest - 1}rem) / ${Math.max(widest, 3)})`,
                      maxWidth: rows.length === 1 ? "9rem" : "7.5rem",
                    }}
                  >
                    <span className="text-[11px] font-bold text-ink-soft">Round {i + 1}</span>
                    <RoundRows r={r} you={you} colours={colours} />
                    <span className="flex w-full justify-between px-0.5">
                      {[you, partner].map((role) => (
                        <span
                          key={role}
                          className={`rounded-full px-1.5 text-xs font-black tabular-nums ${won(role) ? "bg-primary text-primary-foreground" : "cm-score"}`}
                          style={
                            won(role)
                              ? undefined
                              : scoreColour(role === you ? colours.mine : colours.theirs)
                          }
                        >
                          {r.scores[role].toFixed(1)}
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
          const pressed = mineReady && choice === c;
          return (
            <button
              key={c}
              type="button"
              aria-pressed={pressed}
              onClick={() => onEnd(c, !pressed)}
              className={`${c === "again" ? button.primary : button.secondary} h-11 w-full min-w-0 justify-center px-3`}
            >
              {pressed ? "Not yet" : c === "lobby" ? "Lobby" : "Again"}
            </button>
          );
        })}
      </div>
      {/* As Suit Yourself's who won: what your partner chose, and when you've chosen differently. */}
      {booth.clash ? (
        <p className="-my-1 min-h-5 text-sm font-semibold text-pink-ink">
          You both need to pick the same one
        </p>
      ) : (
        <p className="-my-1 min-h-5 text-sm text-ink-soft">
          {mineReady && choice
            ? `Waiting for ${partnerName || "your partner"}`
            : booth.ready[partner] && choice === "lobby"
              ? `${them} wants to go back to the lobby`
              : booth.ready[partner] && choice === "again"
                ? `${them} is ready to go again`
                : ""}
        </p>
      )}
      <div className="w-full [&>div]:mt-0 [&>div]:pt-3">
        <DateFeedback booth={getBooth()} />
      </div>
    </section>
  );
}

/**
 * A round on who won (the owner, round 15): three thin rows, the note's in the middle so yours and your partner's
 * sit either side of it to compare; each a little wave, always moving (round 16), and its Hz. The note's Hz in a deep
 * yellow in light mode (Magnolia's yellow on white can't be read), the bright yellow in dark mode.
 */
const NOTE_TEXT = "text-[color-mix(in_oklch,var(--primary-edge)_72%,black)] dark:text-primary";
function RoundRows({ r, you, colours }: { r: Played; you: Role; colours: Colours }) {
  const n = (f: number | null) => (f === null ? "—" : `${Math.round(f)} Hz`);
  const num = "text-[12px] leading-none font-extrabold tabular-nums whitespace-nowrap";
  const rows: Array<[number | null, string, string]> = [
    [r.guesses[you], colours.mine.colour, ""],
    [r.target, NOTE_COLOUR, NOTE_TEXT],
    [r.guesses[other(you)], colours.theirs.colour, ""],
  ];
  return (
    <div className="flex w-full flex-col gap-1 rounded-[14px] bg-card p-1.5 shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]">
      {rows.map(([f, c, cls], k) => (
        <div
          key={k}
          data-testid="round-row"
          className="flex h-6 items-center gap-1.5 rounded-md px-1.5"
          style={{ background: `color-mix(in oklch, ${c} ${k === 1 ? 24 : 14}%, var(--card))` }}
        >
          <span className="h-full flex-1">
            {f !== null && (
              <SoundPicture bare style="strings" pos={toPos(f)} playing held colour={c} label="" />
            )}
          </span>
          <span className={`${num} ${cls}`} style={cls ? undefined : { color: c }}>
            {n(f)}
          </span>
        </div>
      ))}
    </div>
  );
}

// --- The glass bar (P12) ---

/** In the room's glass bar: a pill per round (the current dark; a played one with its winner's dot), the score. */
export function DialedInBar({
  m,
  you,
  partnerName,
  colours,
}: {
  m: Match;
  you: Role;
  partnerName: string;
  colours: Colours;
}) {
  const winnerShown = useWinnerShown(m);
  const partner = other(you);
  if (m.screen === "settings")
    return (
      <span className="rounded-full bg-foreground px-3 py-1 text-sm font-extrabold text-background">
        Dialed In
      </span>
    );
  const totals = totalsOf(m);
  const over = m.screen === "end";
  // The rounds so far and the one being played, never empty placeholders (the owner: they read as rounds left).
  const shown = m.screen === "round" ? m.rounds.length + 1 : m.rounds.length;
  const current =
    m.screen === "round"
      ? m.rounds.length
      : m.screen === "reveal" || (over && !winnerShown)
        ? m.rounds.length - 1
        : -1;
  const them = partnerName || "Partner";
  const name = (r: Role) => (r === you ? "You" : them);
  const dot = { [you]: colours.mine.colour, [partner]: colours.theirs.colour } as Record<
    Role,
    string
  >;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      <ol aria-label="Rounds" className="contents">
        {Array.from({ length: shown }, (_, i) => {
          const r = m.rounds[i];
          const who = r
            ? r.point === "both"
              ? "a point each"
              : r.point === "none"
                ? "nobody"
                : name(r.point)
            : null;
          const now = i === current;
          return (
            <li
              key={i}
              aria-current={now ? "step" : undefined}
              aria-label={`Round ${i + 1}${who ? `: ${who}` : ""}`}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1 ${now ? "bg-foreground font-extrabold text-background" : "bg-secondary text-muted-foreground"}`}
            >
              <span className="opacity-60">{i + 1}</span>
              {r && r.point !== "none" && (
                <span aria-hidden className="flex -space-x-1">
                  {r.point !== partner && <Dot colour={dot[you]} />}
                  {r.point !== you && <Dot colour={dot[partner]} />}
                </span>
              )}
            </li>
          );
        })}
      </ol>
      <span
        data-testid="score"
        className="ml-2 rounded-full bg-card px-3 py-1 font-extrabold shadow-[0_0_0_2px_var(--border)]"
      >
        <span className="cm-score" style={scoreColour(colours.mine)}>
          {`You ${totals[you]}`}
        </span>
        {" – "}
        <span className="cm-score" style={scoreColour(colours.theirs)}>
          {`${totals[partner]} ${them}`}
        </span>
      </span>
    </div>
  );
}
