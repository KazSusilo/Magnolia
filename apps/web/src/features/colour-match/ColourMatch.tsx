"use client";

import {
  ANSWER_SECONDS,
  BEST_OF,
  largeTextShade,
  SEE_SECONDS,
  hex,
  hsbToRgb,
  matchOutcome,
  matchTotals,
  roundPhase,
  type BoothState,
  type ColourMatchState,
  type ColourSettings,
  type Hsb,
  type Role,
  type RoundPoint,
} from "@magnolia/shared";
import { Infinity as InfinityIcon, Timer, Trophy } from "lucide-react";
import { flushSync } from "react-dom";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useLayoutEffect,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import { button, panel } from "@/components/ui/styles";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { ReadyBox } from "@/features/photobooth/LayoutStep";
import type { Palette } from "@/features/call/CallTiles";
import { getBooth } from "@/lib/analytics";
import { realMs, roomGameNow } from "@/features/rooms/gameClock";

/**
 * Colour Match (#55, the screens: #57): settings agreed together, the colour for a moment, three bars to make it
 * again, the reveal, who won. The room referees everything (picks the colour, holds the guesses, scores them); this
 * only shows the room's state and sends what you do. The same three columns on every screen: you · the game · your
 * partner, so the cameras never change shape.
 */

type Match = ColourMatchState;
type Played = Match["rounds"][number];

/**
 * A score in someone's colour (the owner: "match the camera"): their camera's colour, unless it's too pale to read on
 * white (under 3:1: Violet, Orange, Baby Blue, Lime), when its darker shade is used in light mode. Dark mode: always
 * the camera's (every colour reads on the dark card). See .cm-score in globals.css.
 */
function scoreColour(p: Palette): CSSProperties {
  return {
    ["--cm-score-light" as string]: largeTextShade(p),
    ["--cm-score-dark" as string]: p.colour,
  };
}

const css = (c: Hsb) => `rgb(${hsbToRgb(c).join(", ")})`;
const secs = (v: number | null) => (v === null ? "No limit" : `${v}s`);
const other = (r: Role): Role => (r === "host" ? "guest" : "host");

/**
 * The room's clock, read on every render (so it's never stale, e.g. the moment your partner is back, review M2), and
 * ticking 10 times a second while something counts down.
 */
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
  // (#75 P3: on the room's game clock; at real speed, this browser's tenth plus the offset. The tick stays a real tenth: at 4× a
  // tick is 0.4 s of game time, so a fast-clock test of time's up with a guess moved could miss the room's 1 s grace:
  // that's tested at real speed.)
  return roomGameNow(clockOffset, tenths * 100);
}

/**
 * The mockup's useGlide (P8b): moves between screens with the browser's view transitions (things with the same name
 * glide between places; the rest cross-fade, 0.35 s). Used for the same moves as the mockup: the colour → the bars,
 * a lock-in → the reveal, the reveal → the next colour, the reveal → who won, Again → the settings. Not the settings
 * → the first colour (the mockup's colour just fades in there). Nothing with less motion.
 */
function go(update: () => void) {
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  if (doc.startViewTransition && !reduced) doc.startViewTransition(() => flushSync(update));
  else update();
}
const glide = (name: string): CSSProperties => ({ viewTransitionName: name });

/** Which screen a booth shows (the reveal and the deciding round's reveal are the same screen). */
const screenOf = (b: BoothState) =>
  b.colourMatch?.screen === "end" ? "reveal" : (b.colourMatch?.screen ?? "none");

/** P8b: the mockup's animations, unless the device asked for less motion. */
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

/** P8b, the mockup's CountUp: a number that counts up to its value (0.7 s, easing out), or just shows it. */
function CountUp({ value, on, ms = 700 }: { value: number; on: boolean; ms?: number }) {
  const [shown, setShown] = useState(on ? 0 : value);
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const start = performance.now();
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      setShown(value * (1 - (1 - k) ** 3));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, on, ms]);
  return <>{(on ? shown : value).toFixed(1)}</>;
}

export interface ColourMatchProps {
  booth: BoothState;
  you: Role;
  myName: string;
  partnerName: string;
  /** Your partner is here (P7: the round waits while they're away). */
  present: boolean;
  clockOffset: number;
  /** Each person's colour (#20): their dots, scores and side of the recap. */
  colours: { mine: Palette; theirs: Palette };
  cameras: { you: ReactNode; partner: ReactNode };
  headingRef?: Ref<HTMLHeadingElement>;
  onSettings: (s: ColourSettings) => void;
  /** Ready on the settings screen, or Next round. */
  onReady: (ready: boolean) => void;
  /** False when it couldn't be sent (no connection): nothing changes on screen. */
  onLock: (round: number, guess: Hsb | null) => boolean;
  onEnd: (choice: "again" | "lobby", ready: boolean) => void;
}

export function ColourMatch(fromRoom: ColourMatchProps) {
  // The room's state as shown: a move between screens goes through go() (the mockup's moves), the rest at once.
  const [booth, setBooth] = useState(fromRoom.booth);
  useLayoutEffect(() => {
    if (fromRoom.booth === booth) return;
    const from = screenOf(booth);
    const to = screenOf(fromRoom.booth);
    const show = () => setBooth(fromRoom.booth);
    // (Settings → the first colour: no glide, as in the mockup; any other change of screen glides.)
    if (from === to || (from === "settings" && to === "round")) show();
    else go(show);
  }, [fromRoom.booth, booth]);
  const props = { ...fromRoom, booth };
  const m = props.booth.colourMatch;
  if (!m) return null;
  // (Your partner's name as the room keeps it, if this page hasn't seen them yet: e.g. they left before you came.)
  const partnerName = props.partnerName || props.booth.names[other(props.you)] || "";
  return <Screens {...props} partnerName={partnerName} m={m} />;
}

/**
 * P5: the deciding round's reveal stays 3 s, then who won (also when you come back to a finished match), gliding
 * there as in the mockup. One key per finished match: Again then as many rounds waits its 3 s too (review M1).
 */
function useWinnerShown(m: Match | null, glides: boolean): boolean {
  const endKey = m?.screen === "end" ? m.rounds.map((r) => hex(r.target)).join() : null;
  const [shownFor, setShownFor] = useState<string | null>(null);
  useEffect(() => {
    if (endKey === null) return;
    const show = () => setShownFor(endKey);
    // (#75 P3: 3 s of game time.)
    const t = setTimeout(() => (glides ? go(show) : show()), realMs(3000));
    return () => clearTimeout(t);
  }, [endKey, glides]);
  return endKey !== null && shownFor === endKey;
}

function Screens(props: ColourMatchProps & { m: Match }) {
  const { m, you, cameras } = props;
  const partner = other(you);
  const winnerShown = useWinnerShown(m, true);

  const middle =
    m.screen === "settings" ? (
      <Settings {...props} />
    ) : m.screen === "round" && m.round ? (
      <PlayRound key={m.rounds.length} {...props} />
    ) : m.screen === "end" && winnerShown ? (
      <Winner {...props} />
    ) : m.rounds.length > 0 ? (
      <RevealMiddle {...props} r={m.rounds.at(-1)!} />
    ) : null;

  const revealing =
    (m.screen === "reveal" || (m.screen === "end" && !winnerShown)) && m.rounds.length > 0;
  const last = m.rounds.at(-1);
  return (
    <main
      data-testid="colour-match"
      className="mt-6 grid w-full items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)]"
    >
      <div className="order-2 flex flex-col gap-3 lg:order-1">
        <Camera testId="cm-camera-you" name="cam-you">
          {cameras.you}
        </Camera>
        {revealing && last && <Guess {...props} r={last} role={you} />}
      </div>
      <div className="order-1 lg:order-2">{middle}</div>
      <div className="order-3 flex flex-col gap-3">
        <Camera testId="cm-camera-partner" name="cam-partner">
          {cameras.partner}
        </Camera>
        {revealing && last && <Guess {...props} r={last} role={partner} />}
      </div>
    </main>
  );
}

/** A portrait camera that keeps its shape on every screen. */
function Camera({ testId, name, children }: { testId: string; name: string; children: ReactNode }) {
  return (
    <div data-testid={testId} style={glide(name)} className="aspect-[3/4] w-full">
      {children}
    </div>
  );
}

// --- Settings (P1) ---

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
}: ColourMatchProps & { m: Match }) {
  const partner = other(you);
  const mine = m.picks[you];
  const theirs = m.picks[partner];
  const who = partnerName || "Your partner";
  const agree =
    mine.see === theirs.see && mine.answer === theirs.answer && mine.bestOf === theirs.bestOf;
  const pick = (change: Partial<ColourSettings>) => onSettings({ ...mine, ...change });
  const wants = (on: boolean, text: string, change: Partial<ColourSettings>) => (
    <div className="flex h-6 items-center">
      {on && present && (
        <button
          type="button"
          onClick={() => pick(change)}
          className="rounded-full px-2.5 py-0.5 text-xs font-bold hover:underline"
          style={{ background: colours.theirs.tint, color: colours.theirs.ink }}
        >
          {who} wants {text}
        </button>
      )}
    </div>
  );
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-extrabold outline-none">
        Colour Match
      </h1>
      <p className="max-w-sm text-center text-sm text-ink-soft">
        See a colour for a moment, then mix it from memory, closest gets the point
      </p>
      <Choice
        title="See the colour for"
        options={SEE_SECONDS}
        mine={mine.see}
        theirs={present ? theirs.see : null}
        show={secs}
        onPick={(see) => pick({ see })}
        colours={colours}
        help={wants(mine.see !== theirs.see, secs(theirs.see), { see: theirs.see })}
      />
      <Choice
        title="Time to answer"
        options={ANSWER_SECONDS}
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
        options={BEST_OF}
        mine={mine.bestOf}
        theirs={present ? theirs.bestOf : null}
        show={(v) => `Best of ${v}`}
        onPick={(bestOf) => pick({ bestOf })}
        colours={colours}
        help={wants(mine.bestOf !== theirs.bestOf, `best of ${theirs.bestOf}`, {
          bestOf: theirs.bestOf,
        })}
      />
      {/* The photobooth's Ready; until you agree it can't be pressed and says why (the owner, round 15). */}
      <ReadyBox
        you={you}
        ready={booth.ready}
        partnerName={partnerName}
        onReady={onReady}
        disabled={!agree || !present}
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
  /** undefined / null for "not here" where null is a real choice: see the callers. */
  theirs: T | null | undefined;
  show: (v: T) => string;
  onPick: (v: T) => void;
  colours: { mine: Palette; theirs: Palette };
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
              <Label text={show(o)} />
              {(m || t) && (
                // Both people's dots on the pill's corner (the owner, rounds 4–7).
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

function Label({ text }: { text: string }) {
  return (
    <span className="flex items-center gap-1">
      {text === "No limit" ? (
        <InfinityIcon aria-hidden className="size-4" />
      ) : !text.startsWith("Best") ? (
        <Timer aria-hidden className="size-4" />
      ) : null}
      {text}
    </span>
  );
}

// --- A round: see it (P2), then match it (P3) ---

function PlayRound(props: ColourMatchProps & { m: Match }) {
  const { m, you, present, clockOffset, partnerName, headingRef, onLock } = props;
  const round = m.round!;
  const index = m.rounds.length;
  const paused = round.pausedAt !== null || !present;
  const now = useRoomNow(clockOffset, !paused);
  const { phase, endsAt } = roundPhase(round, m.settings, now);
  // The screen as shown: the room's clock says when, go() glides the colour away and the bars in (the mockup's
  // see → match).
  const [shownPhase, setShownPhase] = useState(phase);
  useLayoutEffect(() => {
    if (phase !== shownPhase) go(() => setShownPhase(phase));
  }, [phase, shownPhase]);
  const left =
    endsAt === null ? null : Math.max(0, Math.ceil((endsAt - (round.pausedAt ?? now)) / 1000));
  // (The colour's own seconds, so it fades out on 0, not on the answer time: review.)
  const seeLeft = Math.max(
    0,
    Math.ceil((round.startedAt + m.settings.see * 1000 - (round.pausedAt ?? now)) / 1000),
  );
  // (The bar stands still while the round does: the room's pause, or your partner away before it says so.)
  const stillAt = round.pausedAt ?? (present ? null : now);
  const moving = useMotion();
  // Your bars: somewhere random each round (chosen here, in your browser).
  const [guess, setGuess] = useState<Hsb>(() => ({
    // (The mockup's randomColour: never near black or grey.)
    h: Math.floor(Math.random() * 360),
    s: 35 + Math.round(Math.random() * 60),
    b: 35 + Math.round(Math.random() * 60),
  }));
  const [touched, setTouched] = useState(false);
  const [sent, setSent] = useState(false);
  // P8b: Lock in's little press (0.45 s), then it's sent.
  const [pressing, setPressing] = useState(false);
  const locked = round.locked[you] || sent;
  const lock = (g: Hsb | null) => {
    if (locked) return;
    // Only once it's really sent; and if the room hasn't said so 2 s later (refused, or lost), Lock in comes back
    // (review H1: you could be stuck on "Locked in" forever).
    if (onLock(index, g)) setSent(true);
  };
  useEffect(() => {
    if (!sent || round.locked[you]) return;
    const t = setTimeout(() => setSent(false), 2000);
    return () => clearTimeout(t);
  }, [sent, round.locked, you]);
  // Time's up: what the bars show is locked in for you; never moved: no answer (#57). Not while it stands still.
  const lockRef = useRef(lock);
  useEffect(() => {
    lockRef.current = lock;
  });
  // P8b: Lock in's little press (0.45 s of game time: #75 review M3), then it's sent; time's up plays it too (within the room's 1 s grace).
  const press = (g: Hsb | null) => {
    if (locked || pressing) return;
    if (!moving) return lock(g);
    setPressing(true);
    setTimeout(() => {
      setPressing(false);
      lockRef.current(g);
    }, realMs(450));
  };
  const pressRef = useRef(press);
  useEffect(() => {
    pressRef.current = press;
  });
  const timeUp = phase === "match" && endsAt !== null && !paused && now >= endsAt;
  // (Once a round, even if the effect runs twice: review L1.)
  const fired = useRef(false);
  useEffect(() => {
    if (!timeUp || fired.current) return;
    fired.current = true;
    pressRef.current(touched ? guess : null);
  }, [timeUp]); // eslint-disable-line react-hooks/exhaustive-deps

  const who = partnerName || "Your partner";
  const status = !present
    ? `Waiting for ${who} to come back`
    : round.locked[other(you)]
      ? `${who} locked in`
      : `${who} is matching…`;

  if (shownPhase === "see")
    return (
      <div className="flex flex-col items-center gap-3">
        {/* P8b: it fades in with a tiny grow. */}
        <div className={`w-full ${moving ? "cm-appear" : ""}`}>
          <div
            role="img"
            aria-label="The colour"
            style={{ background: css(round.target), ...glide("target") }}
            className="aspect-square w-full rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
          />
        </div>
        <Countdown
          left={seeLeft}
          total={m.settings.see}
          from={round.startedAt}
          now={now}
          pausedAt={stillAt}
        />
        <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">
          Remember this colour
        </h2>
        {!present && <p className="text-sm font-bold text-blue-ink">{status}</p>}
      </div>
    );

  const own = round.guesses[you];
  const shownGuess = locked && own ? own : guess;
  return (
    <section className={`${panel} flex flex-col items-center gap-5 p-6`} style={glide("picker")}>
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        Match it
      </h2>
      <div
        role="img"
        aria-label="Your colour"
        style={{ background: css(shownGuess) }}
        className={`aspect-[2/1] w-full max-w-md rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)] ${pressing ? "cm-stamp" : ""}`}
      />
      <ColourBars
        value={shownGuess}
        disabled={locked || pressing}
        onChange={(g) => {
          setTouched(true);
          setGuess(g);
        }}
      />
      {left !== null && (
        <div className="w-full max-w-md">
          <Countdown
            left={left}
            total={m.settings.answer!}
            from={round.startedAt + m.settings.see * 1000}
            now={now}
            pausedAt={stillAt}
          />
        </div>
      )}
      {locked ? (
        <button type="button" className={button.primary} disabled>
          Locked in ✓
        </button>
      ) : (
        <button
          type="button"
          className={button.primary}
          disabled={pressing}
          onClick={() => press(guess)}
        >
          {pressing ? "Locked in ✓" : "Lock in"}
        </button>
      )}
      <p className="h-4 text-sm font-bold text-blue-ink">{status}</p>
    </section>
  );
}

/**
 * The time left: the seconds, and the yellow bar draining smoothly (one animation for the whole time, P8b), started
 * where the room's clock is and standing still while the round does (P7).
 */
function Countdown({
  left,
  total,
  from,
  now,
  pausedAt,
}: {
  left: number;
  total: number;
  /** When this countdown started (the room's clock). */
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

/** Three unlabelled bars (hue, saturation, brightness; named for screen readers), each showing what moving it does. */
function ColourBars({
  value,
  onChange,
  disabled,
}: {
  value: Hsb;
  onChange: (v: Hsb) => void;
  disabled: boolean;
}) {
  const hue = `linear-gradient(to right, ${[0, 60, 120, 180, 240, 300, 359].map((h) => css({ h, s: value.s, b: value.b })).join(",")})`;
  const sat = `linear-gradient(to right, ${css({ ...value, s: 0 })}, ${css({ ...value, s: 100 })})`;
  const bri = `linear-gradient(to right, ${css({ ...value, b: 0 })}, ${css({ ...value, b: 100 })})`;
  const bars: Array<[keyof Hsb, number, string, string]> = [
    ["h", 359, hue, "Hue"],
    ["s", 100, sat, "Saturation"],
    ["b", 100, bri, "Brightness"],
  ];
  return (
    <div className="flex w-full max-w-md flex-col gap-4">
      {bars.map(([k, max, bg, name]) => (
        <input
          key={k}
          type="range"
          min={0}
          max={max}
          step={1}
          value={value[k]}
          aria-label={name}
          disabled={disabled}
          onChange={(e) => onChange({ ...value, [k]: Number(e.target.value) })}
          className="colour-bar h-9 w-full cursor-pointer appearance-none rounded-full disabled:cursor-default"
          style={{ background: bg, ["--here" as string]: css(value) }}
        />
      ))}
    </div>
  );
}

// --- The reveal (P4, P4b) ---

/** Someone's guess under their camera: their colour (its hex code on it), their score, +1 if it's theirs. */
function Guess({
  r,
  role,
  you,
  myName,
  partnerName,
  colours,
}: ColourMatchProps & { r: Played; role: Role }) {
  const moving = useMotion();
  const name = (role === you ? myName : partnerName) || (role === you ? "You" : "Your partner");
  const g = r.guesses[role];
  const won = r.point === role || r.point === "both";
  return (
    <div className="flex w-full flex-col items-center gap-2">
      {g ? (
        <div
          role="img"
          aria-label={`${name}'s guess`}
          style={{ background: css(g) }}
          className="relative aspect-[2/1] w-full rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
        >
          <HexTag code={hex(g)} where="left" />
        </div>
      ) : (
        <div className="grid aspect-[2/1] w-full place-items-center rounded-[22px] border-2 border-dashed border-edge text-sm font-bold text-ink-soft">
          No answer
        </div>
      )}
      <p
        data-testid={`score-${role}`}
        className="cm-score flex items-center gap-2 text-2xl leading-none font-black tabular-nums"
        style={scoreColour(role === you ? colours.mine : colours.theirs)}
      >
        <CountUp value={r.scores[role]} on={moving} />
        {won && (
          // P8b: it pops in after the count.
          <span
            className={`rounded-full bg-primary px-2 text-sm leading-6 text-primary-foreground ${moving ? "cm-pop" : ""}`}
            style={moving ? { animationDelay: "700ms" } : undefined}
          >
            +1
          </span>
        )}
      </p>
    </div>
  );
}

function HexTag({ code, where }: { code: string; where: "left" | "centre" }) {
  return (
    <span
      className={`absolute bottom-3 ${where === "left" ? "left-3" : "left-1/2 -translate-x-1/2"} rounded-full bg-card px-2.5 py-0.5 font-mono text-xs font-bold tracking-wide text-foreground shadow-[0_0_0_2px_var(--border)]`}
    >
      {code}
    </span>
  );
}

/** "You get the point" for you; your partner by name ("Sam gets the point", or "Your partner gets the point"). */
function pointText(p: RoundPoint, names: Record<Role, string>, you: Role): string {
  if (p === "both") return "A tie: a point each";
  if (p === "none") return "Nobody gets the point";
  return p === you ? "You get the point" : `${names[p]} gets the point`;
}

function RevealMiddle({
  m,
  r,
  you,
  myName,
  partnerName,
  booth,
  onReady,
  headingRef,
}: ColourMatchProps & { m: Match; r: Played }) {
  const names = names_(you, myName, partnerName, true);
  return (
    <div className="flex flex-col items-center gap-3">
      <div
        role="img"
        aria-label="The colour"
        style={{ background: css(r.target), ...glide("target") }}
        className="relative aspect-square w-full rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
      >
        <HexTag code={hex(r.target)} where="centre" />
      </div>
      <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">
        {pointText(r.point, names, you)}
      </h2>
      {m.screen === "reveal" ? (
        <ReadyBox
          you={you}
          ready={booth.ready}
          partnerName={partnerName}
          onReady={onReady}
          label="Next round"
        />
      ) : (
        // The deciding round (P5): who won, where Next round would be; then the winner screen.
        <p className="text-sm font-bold text-ink-soft">{matchLine(m, names, you)}</p>
      )}
    </div>
  );
}

function matchLine(m: Match, names: Record<Role, string>, you: Role): string {
  const o = matchOutcome(
    m.rounds.map((r) => r.point),
    m.settings.bestOf,
  );
  if (o === you) return "You win the match!";
  return o === "host" || o === "guest" ? `${names[o]} wins the match!` : "It's a draw!";
}

/**
 * Each person's name: on the scoreboard a partner with no name is "Partner" (#57); in sentences "Your partner"
 * ("Your partner gets the point", #58 P16).
 */
function names_(
  you: Role,
  myName: string,
  partnerName: string,
  sentence = false,
): Record<Role, string> {
  const mine = myName || "You";
  const theirs = partnerName || (sentence ? "Your partner" : "Partner");
  return you === "host" ? { host: mine, guest: theirs } : { host: theirs, guest: mine };
}

// --- Who won (P6) ---

/** At most two centred rows (the owner): 2 → 2; 3 → 2, 1; 4 → 2, 2; 5 → 3, 2; 6 → 3, 3; 7 → 4, 3. */
export function chipRows(n: number): number[] {
  if (n <= 2) return [n];
  const top = Math.ceil(n / 2);
  return [top, n - top];
}

function Winner({
  m,
  you,
  myName,
  partnerName,
  booth,
  colours,
  headingRef,
  onEnd,
}: ColourMatchProps & { m: Match }) {
  const names = names_(you, myName, partnerName);
  const said = names_(you, myName, partnerName, true);
  const partner = other(you);
  const points = m.rounds.map((r) => r.point);
  const outcome = matchOutcome(points, m.settings.bestOf);
  const totals = matchTotals(points);
  const rows = chipRows(m.rounds.length);
  const mineReady = booth.ready[you];
  const choice = booth.choice;
  return (
    // (Two rows of chips: a little tighter, so it still fits 1280 × 800.)
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <Trophy aria-hidden className="size-10 text-primary" />
      <h1 ref={headingRef} tabIndex={-1} className="text-3xl font-extrabold outline-none">
        {outcome === "draw" || outcome === null
          ? "Draw"
          : outcome === you
            ? "You win!"
            : `${said[outcome]} wins!`}
      </h1>
      <p data-testid="totals" className="text-lg font-bold">
        <span className="cm-score" style={scoreColour(colours.mine)}>
          {`${names[you]} ${totals[you]}`}
        </span>
        {" – "}
        <span className="cm-score" style={scoreColour(colours.theirs)}>
          {`${totals[partner]} ${names[partner]}`}
        </span>
      </p>
      <ol aria-label="Round by round" className="flex w-full flex-col items-center gap-2.5">
        {rows.map((count, row) => {
          const from = rows.slice(0, row).reduce((a, b) => a + b, 0);
          return (
            <li key={row} data-testid="chip-row" className="flex w-full justify-center gap-4">
              {m.rounds.slice(from, from + count).map((r, j) => (
                <Chip
                  key={from + j}
                  r={r}
                  i={from + j}
                  you={you}
                  colours={colours}
                  rows={rows.length}
                  widest={Math.max(...rows)}
                />
              ))}
            </li>
          );
        })}
      </ol>
      <div className="flex gap-3">
        {(["lobby", "again"] as const).map((c) => {
          const pressed = mineReady && choice === c;
          return (
            <button
              key={c}
              type="button"
              aria-pressed={pressed}
              className={pressed ? button.secondary : button.primary}
              onClick={() => onEnd(c, !pressed)}
            >
              {c === "lobby" ? "Lobby" : "Again"}
            </button>
          );
        })}
      </div>
      {mineReady && choice && (
        <p className="text-sm text-ink-soft">Waiting for {partnerName || "your partner"}</p>
      )}
      <div className="w-full">
        <DateFeedback booth={getBooth()} />
      </div>
    </section>
  );
}

/** A round in the recap: your guess on the left half, your partner's on the right, the colour a circle between. */
function Chip({
  r,
  i,
  you,
  colours,
  rows,
  widest,
}: {
  r: Played;
  i: number;
  you: Role;
  colours: { mine: Palette; theirs: Palette };
  rows: number;
  widest: number;
}) {
  const partner = other(you);
  const moving = useMotion();
  const half = (g: Hsb | null) => (g ? css(g) : "var(--muted)");
  const won = (role: Role) => r.point === role || r.point === "both";
  return (
    <div
      data-testid="chip"
      className={`flex flex-col items-center gap-1 ${rows === 1 ? "max-w-32" : "max-w-[6.5rem]"} ${moving ? "cm-rise" : ""}`}
      style={{
        width: `calc((100% - ${widest - 1}rem) / ${Math.max(widest, 3)})`,
        // P8b: the chips rise in one by one.
        ...(moving ? { animationDelay: `${i * 110}ms` } : {}),
      }}
    >
      <span className="text-[11px] font-bold text-ink-soft">Round {i + 1}</span>
      <span
        data-testid="chip-swatch"
        className="grid aspect-[4/3] w-full place-items-center overflow-hidden shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
        style={{
          // (Corners in proportion: the same curve at any size.)
          borderRadius: "12.5% / 16.7%",
          background: `linear-gradient(to right, ${half(r.guesses[you])} calc(50% - 1.5px), var(--card) 0 calc(50% + 1.5px), ${half(r.guesses[partner])} 0)`,
        }}
      >
        <span
          className="aspect-square h-3/5 rounded-full"
          style={{ background: css(r.target), boxShadow: "0 0 0 3px var(--card)" }}
        />
      </span>
      <span className="flex w-full justify-between px-0.5">
        {[you, partner].map((role) => (
          <span
            key={role}
            className={`rounded-full px-1.5 text-xs font-black tabular-nums ${won(role) ? "bg-primary text-primary-foreground" : "cm-score"}`}
            style={
              won(role) ? undefined : scoreColour(role === you ? colours.mine : colours.theirs)
            }
          >
            {r.scores[role].toFixed(1)}
          </span>
        ))}
      </span>
    </div>
  );
}

// --- The glass bar (P8) ---

/** In the room's glass bar: a pill per round (the current one dark; a played one with its winner's dot), the score. */
export function ColourMatchBar({
  m,
  you,
  myName,
  partnerName,
  colours,
}: {
  m: Match;
  you: Role;
  myName: string;
  partnerName: string;
  colours: { mine: Palette; theirs: Palette };
}) {
  const moving = useMotion();
  const winnerShown = useWinnerShown(m, false);
  const names = names_(you, myName, partnerName);
  const partner = other(you);
  if (m.screen === "settings")
    return (
      <span className="rounded-full bg-foreground px-3 py-1 text-sm font-extrabold text-background">
        Colour Match
      </span>
    );
  const totals = matchTotals(m.rounds.map((r) => r.point));
  // (The deciding round's pill stays dark through its 3 s reveal, as in the mockup.)
  const current =
    m.screen === "round"
      ? m.rounds.length
      : m.screen === "reveal" || (m.screen === "end" && !winnerShown)
        ? m.rounds.length - 1
        : -1;
  const dot = { [you]: colours.mine.colour, [partner]: colours.theirs.colour } as Record<
    Role,
    string
  >;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
      <ol aria-label="Rounds" className="contents">
        {Array.from({ length: m.settings.bestOf }, (_, i) => {
          const r = m.rounds[i];
          const who = r
            ? r.point === "both"
              ? "a point each"
              : r.point === "none"
                ? "nobody"
                : names[r.point]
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
        // P8b: it pulses when a point lands (a new element each time the score changes).
        key={`${totals.host}-${totals.guest}`}
        data-testid="score"
        className={`ml-2 rounded-full bg-card px-3 py-1 font-extrabold shadow-[0_0_0_2px_var(--border)] ${moving ? "cm-pulse" : ""}`}
      >
        <span className="cm-score" style={scoreColour(colours.mine)}>
          {`${names[you]} ${totals[you]}`}
        </span>
        {" – "}
        <span className="cm-score" style={scoreColour(colours.theirs)}>
          {`${totals[partner]} ${names[partner]}`}
        </span>
      </span>
    </div>
  );
}
