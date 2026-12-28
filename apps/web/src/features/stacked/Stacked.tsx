"use client";

import {
  STACKED_AUTO_LOCK_MS,
  STACKED_DIFFICULTIES,
  STACKED_LAST_REVEAL_MS,
  STACKED_MAX_COUNT,
  STACKED_NEXT_SPACE_MS,
  encodePile,
  pileCount,
  stackedGameTotals,
  stackedOutcome,
  stackedPhase,
  stackedRule,
  stackedSeconds,
  stackedTallest,
  stackedTimes,
  type BoothState,
  type Role,
  type StackedDifficulty,
  type StackedPile,
  type StackedState,
} from "@magnolia/shared";
import { Box, Lock, Minus, Plus, Trophy } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { button, panel } from "@/components/ui/styles";
import type { Palette } from "@/features/call/CallTiles";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { ReadyBox } from "@/features/photobooth/LayoutStep";
import { realMs, roomGameNow, shownStackedRounds } from "@/features/rooms/gameClock";
import { getBooth } from "@/lib/analytics";
import { CountNumber, CubePile, Kbd, LockedMark, PENALTY_S, Tally, off, useHold } from "./draw";

/**
 * Stacked (#68 the rules, #71 the screens): carried over from the owner's mockup (exp/cube-count-mockups,
 * CubesGame.tsx), its pretend partner, panel and local game replaced by the room's state. The room referees
 * everything (picks the piles, holds the counts, scores them); this shows the room's state and sends what you do. The
 * mockup's three columns: you · the game · your partner.
 */

type Game = StackedState;
type Played = Game["rounds"][number];
type Colours = { mine: Palette; theirs: Palette };

/** P12: the game's name and words, exactly the mockup's (panel.tsx). */
export const STACKED_NAME = "Stacked";
export const STACKED_ABOUT =
  "See a stack of cubes for a moment, then count them from memory, ignore the distractions, quickest and closest wins";
export const STACKED_HINT = "Don't forget the cubes hiding underneath";
export const LEVEL_NAME: Record<StackedDifficulty, string> = {
  easy: "Easy",
  normal: "Normal",
  hard: "Hard",
};
/** Each difficulty's line, under its button (locked in, round 9). */
export const LEVEL_LINES: Record<StackedDifficulty, string> = {
  easy: "A nice warm-up",
  normal: "Careful not to blink",
  hard: "Good luck, you'll need it",
};

/** P11: the flying pile is 62% of the window wide: fully off the left, to fully off the right (100 / 0.62). */
const FLY_W = 0.62;
/** Both locked in: "Both locked in!" for a moment, then the reveal (the mockup's 0.8 s). */
const BOTH_IN_MS = 800;
/** P14: between rounds, what's on screen slides away first (0.32 s; the next screen slides in over 0.42 s). */
const LEAVE_MS = 320;
/** A lock-in the room never confirms: Lock in comes back (as Colour Match, #57 review H1, and Dialed In). */
const UNCONFIRMED_MS = 2000;

const secs = (s: number) => `${s.toFixed(1)} s`;
const other = (r: Role): Role => (r === "host" ? "guest" : "host");

/** The room's clock (this browser's plus the offset), re-read exactly at each of `at` (the 3-2-1's seconds, the pile
 * gone, the 60 s up) so a screen changes on the millisecond, never a tick late. Stands still while `running` is off. */
function useRoomNow(clockOffset: number, at: readonly number[], running: boolean): number {
  // (#75 P3: on the room's game clock; its moments' timers in real time.)
  const [now, setNow] = useState(() => roomGameNow(clockOffset));
  const key = at.join();
  useLayoutEffect(() => {
    if (!running) return;
    const t = roomGameNow(clockOffset);
    // (Never before the moment itself: a timer can fire a hair early.)
    const read = (b = 0) => setNow(Math.max(b, roomGameNow(clockOffset)));
    // (A new round, or back after a pause: catch up at once; then a timer for each moment still to come.)
    // (Before the screen is painted: a reading from before would show the 3-2-1 again for a moment.)
    if (Math.abs(t - now) > 50) read();
    const ids = [...at.filter((b) => b > t).map((b) => setTimeout(() => read(b), realMs(b - t)))];
    return () => ids.forEach(clearTimeout);
    // (Only when the moments change, or it stops or starts: not on each reading.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, running, clockOffset]);
  return now;
}

export interface StackedProps {
  booth: BoothState;
  you: Role;
  myName: string;
  partnerName: string;
  /** Your partner is here (P9: the round waits while they're away). */
  present: boolean;
  clockOffset: number;
  colours: Colours;
  cameras: { you: ReactNode; partner: ReactNode };
  headingRef?: Ref<HTMLHeadingElement>;
  onSettings: (level: StackedDifficulty) => void;
  /** Ready on the settings screen, or Next after a reveal. */
  onReady: (ready: boolean) => void;
  /** False when it couldn't be sent (no connection): nothing changes on screen. */
  onLock: (round: number, count: number, ms: number) => boolean;
  onEnd: (choice: "again" | "lobby", ready: boolean) => void;
}

/** Which screen is showing: the room's, with the mockup's moments in between. */
type Screen = "settings" | "ready" | "show" | "count" | "both-in" | "reveal" | "won";

/**
 * What's on screen, from the room's state: the round's moment on the room's clock; "Both locked in!" for 0.8 s
 * before a reveal you watched coming; the last round's reveal for 6.5 s, then who won; and a reveal sliding away
 * (0.32 s) when the next round starts. The glass bar uses it too, so both say the same.
 */
function useShown(m: Game, clockOffset: number, present: boolean) {
  const round = m.round;
  const index = m.rounds.length;
  const level = m.settings.level;
  const times = round ? stackedTimes(round, level, index) : null;
  const paused = !!round && (round.pausedAt !== null || !present);
  const now = useRoomNow(
    clockOffset,
    times
      ? [
          times.readyEnds - 2000,
          times.readyEnds - 1000,
          times.readyEnds,
          times.goneAt,
          times.autoAt,
        ]
      : [],
    m.screen === "round" && !paused,
  );
  const phase = round && m.screen === "round" ? stackedPhase(round, level, index, now).phase : null;

  // The round you were playing (for "Both locked in!" before its reveal; not after a reload into the reveal).
  const [playing, setPlaying] = useState<number | null>(null);
  if (m.screen === "round" && playing !== index) setPlaying(index);
  const revealOf = m.screen === "reveal" || m.screen === "end" ? m.rounds.length - 1 : null;
  const [heldFor, setHeldFor] = useState<number | null>(null);
  const holding = revealOf !== null && playing === revealOf && heldFor !== revealOf;
  useEffect(() => {
    if (!holding) return;
    const t = setTimeout(() => setHeldFor(revealOf), realMs(BOTH_IN_MS));
    return () => clearTimeout(t);
  }, [holding, revealOf]);

  // The last round: its reveal stays 6.5 s, slides away, then who won. One key per finished game.
  // (Back on who won after a reload: who won at once, as your partner has it; the review's L2.) (#74: the game's
  // piles are its key: every game's are new.)
  const watched = playing === revealOf;
  const endKey =
    m.screen === "end" && !holding && watched
      ? m.rounds.map((r) => encodePile(r.pile)).join()
      : null;
  const [endStage, setEndStage] = useState<{ key: string; stage: "leaving" | "won" } | null>(null);
  useEffect(() => {
    if (endKey === null) return;
    // (#75 P3: the reveal's 6.5 s are game time; the slide is the screen's own.)
    const a = setTimeout(
      () => setEndStage({ key: endKey, stage: "leaving" }),
      realMs(STACKED_LAST_REVEAL_MS),
    );
    const b = setTimeout(
      () => setEndStage({ key: endKey, stage: "won" }),
      realMs(STACKED_LAST_REVEAL_MS) + LEAVE_MS,
    );
    return () => (clearTimeout(a), clearTimeout(b));
  }, [endKey]);
  const end =
    m.screen === "end" && !watched
      ? "won"
      : endKey !== null && endStage?.key === endKey
        ? endStage.stage
        : null;

  // Both pressed Next: the reveal slides away (0.32 s) as the next round starts.
  const [revealed, setRevealed] = useState<number | null>(null);
  if (m.screen === "reveal" && revealed !== m.rounds.length) setRevealed(m.rounds.length);
  const [leftFor, setLeftFor] = useState<number | null>(null);
  const nexting = m.screen === "round" && revealed === index && leftFor !== index;
  useEffect(() => {
    if (!nexting) return;
    const t = setTimeout(() => setLeftFor(index), LEAVE_MS);
    return () => clearTimeout(t);
  }, [nexting, index]);
  // Back at the settings (Again): a new game, so its rounds' moments start afresh.
  if (
    m.screen === "settings" &&
    (playing !== null || heldFor !== null || revealed !== null || leftFor !== null || endStage)
  ) {
    setPlaying(null);
    setHeldFor(null);
    setRevealed(null);
    setLeftFor(null);
    setEndStage(null);
  }

  const screen: Screen =
    m.screen === "settings"
      ? "settings"
      : nexting
        ? "reveal"
        : m.screen === "round"
          ? (phase ?? "ready")
          : holding
            ? "both-in"
            : end === "won"
              ? "won"
              : "reveal";
  return {
    screen,
    leaving: nexting || end === "leaving",
    now,
    paused,
    // The round on screen (0 = the first): a reveal's is the one just played.
    i: m.screen === "round" && !nexting ? index : Math.max(0, m.rounds.length - 1),
  };
}

export function Stacked(fromRoom: StackedProps) {
  const m = fromRoom.booth.stacked;
  if (!m) return null;
  // (Your partner's name as the room keeps it, if this page hasn't seen them yet.)
  const partnerName = fromRoom.partnerName || fromRoom.booth.names[other(fromRoom.you)] || "";
  return <Screens {...fromRoom} partnerName={partnerName} m={m} />;
}

function Screens(props: StackedProps & { m: Game }) {
  const { m, you, present, clockOffset, cameras, colours, partnerName } = props;
  const partner = other(you);
  const { screen, leaving, now, paused, i } = useShown(m, clockOffset, present);
  const who = partnerName || "Your partner";
  const last = m.rounds[i];
  const revealing = screen === "reveal" && !!last;
  // Your own lock-in, sent but not yet confirmed by the room (the padlock shows at once).
  const [sent, setSent] = useState<number | null>(null);
  const youIn =
    screen === "both-in" || (!!m.round && (m.round.locked[you] || sent === m.rounds.length));
  const partnerIn = screen === "both-in" || (!!m.round && m.round.locked[partner]);
  useEffect(() => {
    if (sent === null || m.round?.locked[you]) return;
    const t = setTimeout(() => setSent(null), UNCONFIRMED_MS);
    return () => clearTimeout(t);
  }, [sent, m.round, you]);
  // The padlock is for counting; at the reveal the sums take over (the owner, round 7).
  const lockedNow = screen === "count" || screen === "both-in";

  const middle =
    screen === "settings" ? (
      <Settings {...props} />
    ) : screen === "ready" ? (
      <GetReady {...props} now={now} />
    ) : screen === "won" ? (
      <Won {...props} />
    ) : (
      <PlayRound
        {...props}
        screen={screen}
        now={now}
        paused={paused}
        i={i}
        youIn={youIn}
        partnerIn={partnerIn}
        onSent={() => setSent(m.rounds.length)}
      />
    );

  return (
    <main
      data-testid="stacked"
      className="cc-lilac mt-6 grid w-full items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)]"
    >
      <div className="order-2 flex flex-col gap-3 lg:order-1">
        <Camera testId="cc-camera-you" colour={colours.mine} locked={lockedNow && youIn}>
          {cameras.you}
        </Camera>
        {revealing && (
          <Tally
            key={`you-${i}`}
            who="You"
            colour={colours.mine}
            value={last.counts[you]}
            ms={last.ms[you]}
            count={last.count}
            total={last.totals[you]}
            won={last.won === you || last.won === "both"}
          />
        )}
      </div>
      <div
        key={
          screen === "show" || screen === "count" || screen === "both-in"
            ? `round-${i}`
            : `${screen}-${i}`
        }
        data-testid="cc-middle"
        className={`${leaving ? "cc-leave" : "cc-enter"} order-1 lg:order-2`}
      >
        {middle}
      </div>
      <div className="order-3 flex flex-col gap-3">
        <Camera testId="cc-camera-partner" colour={colours.theirs} locked={lockedNow && partnerIn}>
          {cameras.partner}
        </Camera>
        {revealing && (
          <Tally
            key={`partner-${i}`}
            who={who}
            colour={colours.theirs}
            value={last.counts[partner]}
            ms={last.ms[partner]}
            count={last.count}
            total={last.totals[partner]}
            won={last.won === partner || last.won === "both"}
          />
        )}
      </div>
    </main>
  );
}

/**
 * A camera (the real call tile) that keeps its shape; once that person is locked in, the "🔒 Locked in" chip sits on
 * its bottom edge, half over it (the owner, round 9: a pattern to reuse).
 */
function Camera({
  testId,
  colour,
  locked,
  children,
}: {
  testId: string;
  colour: Palette;
  locked: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div data-testid={testId} className="relative aspect-[3/4] w-full">
        {children}
        {locked && (
          <span
            data-testid="locked-chip"
            className="absolute bottom-0 left-1/2 z-30 -translate-x-1/2 translate-y-1/2"
          >
            <span
              className="cc-pop inline-flex h-8 items-center gap-1.5 rounded-full bg-card px-1 pr-3 text-sm font-bold whitespace-nowrap shadow-[0_0_0_2px_var(--border),0_3px_0_var(--edge)]"
              style={{ color: colour.ink }}
            >
              <LockedMark colour={colour} tiny className="" />
              Locked in
            </span>
          </span>
        )}
      </div>
    </div>
  );
}

const Dot = ({ colour }: { colour: string }) => (
  <span className="size-3 shrink-0 rounded-full ring-2 ring-card" style={{ background: colour }} />
);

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
}: StackedProps & { m: Game }) {
  const partner = other(you);
  const mine = m.picks[you].level;
  const theirs = m.picks[partner].level;
  const who = partnerName || "Your partner";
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
      <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-extrabold outline-none">
        {STACKED_NAME}
      </h1>
      <p className="max-w-sm text-center text-sm text-ink-soft">{STACKED_ABOUT}</p>
      <div role="group" aria-label="Difficulty" className="flex flex-col items-center gap-2">
        <p className="text-sm font-bold text-ink-soft">Difficulty</p>
        <div className="flex gap-1.5">
          {STACKED_DIFFICULTIES.map((d) => {
            const me = d === mine;
            const them = present && d === theirs;
            return (
              <button
                key={d}
                type="button"
                aria-pressed={me}
                onClick={() => !me && onSettings(d)}
                data-mine={me || undefined}
                data-theirs={them || undefined}
                className={`press pick-pill relative rounded-2xl bg-card px-4 py-2.5 text-sm font-bold ${me ? "text-foreground" : "text-ink-soft hover:bg-secondary"}`}
              >
                {LEVEL_NAME[d]}
                {(me || them) && (
                  <span aria-hidden className="absolute top-0 right-0 flex -space-x-1">
                    {me && <Dot colour={colours.mine.colour} />}
                    {them && <Dot colour={colours.theirs.colour} />}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {/* Your pick's line (the owner, round 8: casual, not what changes); while you differ, your partner's wish
            in its place (one row, no gap). */}
        <div className="flex h-6 items-center">
          {agree || !present ? (
            <p key={mine} className="cc-rise text-xs font-bold text-ink-soft">
              {LEVEL_LINES[mine]}
            </p>
          ) : (
            <button
              type="button"
              onClick={() => onSettings(theirs)}
              className="cc-pop rounded-full px-2.5 py-0.5 text-xs font-bold whitespace-nowrap hover:underline"
              style={{ background: colours.theirs.tint, color: colours.theirs.ink }}
            >
              {who} wants {LEVEL_NAME[theirs]}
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
        <p className="text-center text-xs font-bold text-ink-soft">{STACKED_HINT}</p>
      </div>
      <ReadyBox
        you={you}
        ready={booth.ready}
        partnerName={partnerName}
        onReady={onReady}
        disabled={!agree || !present}
        buttonClass="w-full max-w-md"
        note={
          !present
            ? `Waiting for ${who} to come back`
            : !agree
              ? "Pick the same difficulty to start"
              : undefined
        }
      />
    </section>
  );
}

// --- A round: get ready (P4), the pile (P11), counting (P5) ---

function GetReady({
  m,
  present,
  partnerName,
  headingRef,
  now,
}: StackedProps & { m: Game; now: number }) {
  const round = m.round!;
  const index = m.rounds.length;
  const times = stackedTimes(round, m.settings.level, index);
  const at = round.pausedAt ?? now;
  const left = Math.min(3, Math.max(1, Math.ceil((times.readyEnds - at) / 1000)));
  return (
    <div className="flex flex-col items-center gap-3">
      {/* Which round: the glass bar shows it, and the top of this box (locked in, round 7). */}
      <div className="relative grid aspect-square w-full place-items-center rounded-[22px] bg-card shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]">
        <span className="absolute top-5 rounded-full bg-secondary px-3 py-1 text-sm font-bold text-ink-soft tabular-nums">
          Round {index + 1} of {shownStackedRounds(m)}
        </span>
        <span
          key={left}
          data-testid="get-ready"
          className="cs-pop text-[9rem] leading-none font-black tabular-nums"
        >
          {left}
        </span>
      </div>
      <h2 ref={headingRef} tabIndex={-1} className="font-bold outline-none">
        Get ready to count
      </h2>
      {!present && (
        <p className="text-sm font-bold text-ink-soft">
          Waiting for {partnerName || "Your partner"} to come back
        </p>
      )}
    </div>
  );
}

function PlayRound({
  m,
  you,
  present,
  partnerName,
  headingRef,
  onLock,
  onReady,
  booth,
  clockOffset,
  screen,
  now,
  paused,
  i,
  youIn,
  partnerIn,
  onSent,
  colours,
}: StackedProps & {
  m: Game;
  screen: "show" | "count" | "both-in" | "reveal";
  now: number;
  paused: boolean;
  i: number;
  youIn: boolean;
  partnerIn: boolean;
  onSent: () => void;
}) {
  const who = partnerName || "Your partner";
  const level = m.settings.level;
  const rule = stackedRule(level, i);
  const height = stackedTallest(level);
  const played = m.rounds[i];
  const round = m.round;
  const pile: StackedPile = (screen === "show" || screen === "count" ? round?.pile : played?.pile)!;
  const lastRound = i + 1 >= shownStackedRounds(m); // (#85 P15: 2 in a test room's short game)
  // (Your partner away: you can still count and lock in, as Dialed In; your time stands still with the round, P9.)
  const canCount = screen === "count" && !youIn;

  // Your count: from 0 each round (P5), 0-99.
  const [value, setValue] = useState(0);
  const step = useCallback(
    (d: number) => setValue((v) => Math.max(0, Math.min(STACKED_MAX_COUNT, v + d))),
    [],
  );
  const times = round ? stackedTimes(round, level, i) : null;
  const lock = useCallback(
    (ms?: number) => {
      if (!canCount || !times) return;
      // P5: your time, measured here to the millisecond, from the pile being gone (the room's clock) to now.
      const took =
        ms ??
        Math.min(
          STACKED_AUTO_LOCK_MS,
          Math.max(
            0,
            Math.round(
              Math.min(roomGameNow(clockOffset), round?.pausedAt ?? Infinity) - times.goneAt,
            ),
          ),
        );
      if (onLock(i, value, took)) onSent();
    },
    [canCount, times, clockOffset, round?.pausedAt, onLock, i, value, onSent],
  );
  // P5: after 60 s of counting, what you have is locked in for you, at 60 s. Not while it stands still.
  const lockRef = useRef(lock);
  useEffect(() => {
    lockRef.current = lock;
  });
  const timeUp = canCount && !paused && !!times && now >= times.autoAt;
  useEffect(() => {
    if (!timeUp) return;
    lockRef.current(STACKED_AUTO_LOCK_MS);
    // (Not sent, the connection down that moment: again each second until it is; the review's L3.)
    const t = setInterval(() => lockRef.current(STACKED_AUTO_LOCK_MS), 1000);
    return () => clearInterval(t);
  }, [timeUp]);

  // P7: Space at the reveal is Next too (not written; your hands stay on F, J and Space): not in its first 0.6 s,
  // not while held down, never at the last round. Again takes it back ("Not yet"), as clicking does.
  const revealAt = useRef(0);
  useEffect(() => {
    if (screen === "reveal") revealAt.current = performance.now();
  }, [screen]);
  const mineReady = booth.ready[you];
  // (Set up as the screen changes, before it's drawn, not after: a key pressed the moment counting opens used to reach
  // the last screen's listener and be lost; on CI's iPhone, whose frames came 1–2 s apart, often enough to see. #75)
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // (Not a shortcut with Ctrl or ⌘, and not while a pop-up such as Leave room is open.)
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest("dialog, [role=dialog], input, textarea"))
        return;
      const k = e.key.toLowerCase();
      if (screen === "reveal" && k === " ") {
        e.preventDefault();
        if (
          !e.repeat &&
          !lastRound &&
          m.screen === "reveal" &&
          performance.now() - revealAt.current > STACKED_NEXT_SPACE_MS
        )
          onReady(!mineReady);
        return;
      }
      if (screen !== "count" && screen !== "show") return;
      if (k === " ") e.preventDefault();
      if (!canCount) return;
      // (Where the key is, not its letter: F and J on any keyboard layout; the review's L4.)
      if (k === "f" || e.code === "KeyF") step(-1);
      else if (k === "j" || e.code === "KeyJ") step(1);
      else if (k === " ") lock();
    };
    // (Space on a button you clicked last, e.g. Next, would also press it when let go: only ours counts.)
    const onUp = (e: KeyboardEvent) => {
      if (
        e.key === " " &&
        e.target instanceof HTMLButtonElement &&
        !e.target.closest("dialog, [role=dialog]")
      )
        e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onUp);
    };
  }, [screen, canCount, step, lock, lastRound, m.screen, onReady, mineReady]);
  const minus = useHold(() => step(-1), canCount);
  const plus = useHold(() => step(1), canCount);

  const shownValue =
    screen === "both-in"
      ? played!.counts[you]
      : youIn && round?.counts[you] != null
        ? round.counts[you]!
        : value;
  const status = !present
    ? `Waiting for ${who} to come back`
    : partnerIn
      ? `${who} locked in`
      : `${who} is counting…`;

  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-5`}>
      {screen === "reveal" && (
        // The count on its own, over the window (never on the pile).
        <p className="cc-pop -mb-1 flex items-baseline gap-2 text-center">
          <span data-testid="cubes" className="text-4xl font-black tabular-nums">
            {pileCount(pile)}
          </span>
          <span className="text-lg font-bold text-ink-soft">cubes</span>
        </p>
      )}
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        {screen === "reveal" ? `${pileCount(pile)} cubes` : "How many cubes?"}
      </h2>
      <Window
        height={height}
        fly={rule.show === "fly"}
        ms={rule.ms}
        pile={pile}
        screen={screen}
        youIn={youIn}
        partnerIn={partnerIn}
        who={who}
        // (Back mid-pile, or a tick late: it carries on from where the room's clock has it.)
        into={
          screen === "show" && times ? Math.max(0, (round!.pausedAt ?? now) - times.readyEnds) : 0
        }
        paused={paused}
        pausedAt={round?.pausedAt ?? null}
        i={i}
      />
      {screen === "show" ? (
        // The cubes show in the same window as counting; the controls are there but not seen (the owner, round 5).
        <div className="invisible w-full max-w-md" aria-hidden>
          <Counter
            value={0}
            canCount={false}
            youIn={false}
            status=""
            minus={minus}
            plus={plus}
            onLock={() => {}}
            colour={colours.mine}
          />
        </div>
      ) : screen === "reveal" && lastRound ? (
        // The last round (as the other games): no button; who won comes up after the sums.
        <p className="flex h-12 items-center text-sm font-bold text-ink-soft">
          That was the last round
        </p>
      ) : screen === "reveal" ? (
        <ReadyBox
          you={you}
          ready={booth.ready}
          partnerName={partnerName}
          // Space works here too, and says so (the owner, round 8), as Lock in does.
          label={
            <>
              Next <Kbd>Space</Kbd>
            </>
          }
          pressedLabel="Not yet"
          onReady={onReady}
          buttonClass="w-full max-w-md"
        />
      ) : (
        <Counter
          value={shownValue}
          canCount={canCount}
          youIn={youIn}
          status={status}
          minus={minus}
          plus={plus}
          onLock={() => lock()}
          colour={colours.mine}
        />
      )}
    </section>
  );
}

/** The window the pile shows in; the pile is drawn at one scale all game. */
function Window({
  height,
  fly,
  ms,
  pile,
  screen,
  youIn,
  partnerIn,
  who,
  into,
  paused,
  pausedAt,
  i,
}: {
  height: number;
  fly: boolean;
  ms: number;
  pile: StackedPile;
  screen: "show" | "count" | "both-in" | "reveal";
  youIn: boolean;
  partnerIn: boolean;
  who: string;
  into: number;
  paused: boolean;
  pausedAt: number | null;
  i: number;
}) {
  return (
    <div
      data-testid="cc-window"
      className="cc-win-lilac relative aspect-[4/3] w-full overflow-hidden rounded-[22px] shadow-[0_0_0_2px_var(--border),0_5px_0_var(--edge)]"
    >
      {screen === "show" && (
        // (A new start after a pause: worked out once as it starts or stops, the browser draws the rest; as Colour
        // Match's draining bar.)
        <Showing
          key={`${i}:${pausedAt}:${paused}`}
          fly={fly}
          ms={ms}
          into={into}
          paused={paused}
          pile={pile}
          height={height}
        />
      )}
      {(screen === "count" || screen === "both-in") && (
        <div className="absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">
          {youIn ? (partnerIn ? "Both locked in!" : `Waiting for ${who}…`) : "How many cubes?"}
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

/** The pile while it shows (P11): in place, a quick fade in and out over its time; flying, across the window. */
function Showing({
  fly,
  ms,
  into: from,
  paused,
  pile,
  height,
}: {
  fly: boolean;
  ms: number;
  into: number;
  paused: boolean;
  pile: StackedPile;
  height: number;
}) {
  const [into] = useState(from);
  return (
    <div
      data-testid="cc-showing"
      data-show={fly ? "fly" : "appear"}
      className={`absolute ${fly ? "inset-y-[6%] left-0" : "inset-[5%]"}`}
      style={{
        ...(fly
          ? { width: `${FLY_W * 100}%`, ["--cc-to" as string]: `${(100 / FLY_W).toFixed(1)}%` }
          : {}),
        // (#75 P3: its game time, drawn in real time.)
        animation: `${fly ? "cc-fly-v" : "cc-flash"} ${realMs(ms)}ms linear both`,
        animationDelay: `-${realMs(Math.min(into, ms))}ms`,
        animationPlayState: paused ? "paused" : "running",
      }}
    >
      <CubePile pile={pile} height={height} />
    </div>
  );
}

function Counter({
  value,
  canCount,
  youIn,
  status,
  minus,
  plus,
  onLock,
  colour,
}: {
  value: number;
  canCount: boolean;
  youIn: boolean;
  status: string;
  minus: ReturnType<typeof useHold>;
  plus: ReturnType<typeof useHold>;
  onLock: () => void;
  colour: Palette;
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
  return (
    <div className="cc-rise flex w-full max-w-md flex-col items-center gap-3">
      <div className="flex w-full items-center justify-center gap-4">
        {side("Count down", minus, <Minus className="size-6" strokeWidth={3} />, "F")}
        <span
          data-testid="count"
          className="relative min-w-32 rounded-[18px] bg-secondary px-4 py-2 text-center"
        >
          <CountNumber value={value} className="text-5xl font-black tabular-nums" />
          {youIn && <LockedMark colour={colour} small className="absolute -top-3 -right-3" />}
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
      <p data-testid="cc-status" className="h-4 text-sm font-bold text-ink-soft">
        {status}
      </p>
    </div>
  );
}

// --- Who won (P6, P8) ---

function Won({
  m,
  you,
  partnerName,
  booth,
  colours,
  headingRef,
  onEnd,
}: StackedProps & { m: Game }) {
  const partner = other(you);
  const who = partnerName || "Your partner";
  const tallest = stackedTallest(m.settings.level);
  const totals = stackedGameTotals(m.rounds);
  const outcome = stackedOutcome(m.rounds, shownStackedRounds(m));
  const sum = (role: Role) => {
    const time = m.rounds.reduce((t, r) => t + r.ms[role], 0);
    return { time, total: totals[role], penalty: totals[role] - time };
  };
  const card = (name: string, role: Role, colour: Palette) => {
    const t = sum(role);
    const won = outcome === role;
    return (
      <div
        data-testid={`total-${role === you ? "you" : "partner"}`}
        data-won={won || undefined}
        className={`flex flex-1 flex-col items-center rounded-[20px] p-3 ${won ? "shadow-[0_0_0_3px_var(--primary-edge)]" : ""}`}
        style={{ background: `color-mix(in oklch, ${colour.colour} 12%, var(--card))` }}
      >
        <span className="text-sm font-bold" style={{ color: colour.ink }}>
          {name}
        </span>
        <span className="text-4xl font-black tabular-nums">{secs(stackedSeconds(t.total))}</span>
        <span className="text-xs font-bold text-ink-soft tabular-nums">
          {secs(stackedSeconds(t.time))}
          {t.penalty > 0 && (
            <>
              {" + "}
              <span className="text-pink-ink">{t.penalty / 1000} s</span>
            </>
          )}
        </span>
      </div>
    );
  };
  // Each answer, laid out the same in every tile (the owner, round 7): the number centred with how far off at its top
  // right, the time, then what it cost (a space kept for it when nothing).
  const cell = (r: Played, role: Role, colour: Palette) => {
    const value = r.counts[role];
    const miss = Math.abs(value - r.count);
    return (
      <span data-testid="cell" className="flex flex-col items-center leading-tight">
        <span className="relative text-sm font-black tabular-nums" style={{ color: colour.ink }}>
          {value}
          {miss > 0 && (
            <span className="absolute -top-1 left-full ml-px text-[9px] leading-none font-black text-pink-ink">
              {off(value, r.count)}
            </span>
          )}
        </span>
        <span className="text-[10px] font-bold text-ink-soft tabular-nums">
          {secs(stackedSeconds(r.ms[role]))}
        </span>
        <span
          className={`rounded-full px-1 text-[10px] font-black whitespace-nowrap tabular-nums ${miss ? "bg-pink-tint text-pink-ink" : "invisible"}`}
        >
          +{miss * PENALTY_S} s
        </span>
      </span>
    );
  };
  const mineReady = booth.ready[you];
  const choice = booth.choice;
  return (
    <section className={`${panel} flex flex-col items-center gap-4 p-6`}>
      <h1
        ref={headingRef}
        tabIndex={-1}
        className="flex items-center gap-2 text-3xl font-extrabold outline-none"
      >
        <Trophy aria-hidden className="size-8 text-primary" />
        {outcome === you ? "You win!" : outcome === partner ? `${who} wins!` : "Draw"}
      </h1>
      <div className="flex w-full gap-3">
        {card("You", you, colours.mine)}
        {card(who, partner, colours.theirs)}
      </div>
      <ol aria-label="Round by round" className="grid w-full grid-cols-5 gap-2">
        {m.rounds.map((r, k) => (
          <li
            key={k}
            data-testid="round-tile"
            className="cc-rise flex flex-col items-center gap-0.5 rounded-[14px] bg-card p-1 shadow-[0_0_0_2px_var(--border)]"
            style={{ animationDelay: `${k * 70}ms` }}
          >
            {/* Which round (7/10) and how many cubes (the cube icon): locked in, round 8. Every tile the same, at one
                cube size. */}
            <span className="flex h-5 w-full items-center justify-between px-1">
              <span className="flex items-center gap-0.5 text-[10px] font-bold text-ink-soft tabular-nums">
                {k + 1}/{m.rounds.length}
              </span>
              <span className="flex items-center gap-0.5 text-sm font-black tabular-nums">
                {r.count}
                <Box aria-label="cubes" className="size-3.5 text-ink-soft" strokeWidth={2.5} />
              </span>
            </span>
            <div className="aspect-[4/3] w-full overflow-hidden">
              <CubePile pile={r.pile} still height={tallest} />
            </div>
            <span className="flex w-full justify-around">
              {cell(r, you, colours.mine)}
              {cell(r, partner, colours.theirs)}
            </span>
          </li>
        ))}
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
              className={`${c === "again" ? button.primary : button.secondary} h-11 w-full justify-center`}
            >
              {pressed ? "Not yet" : c === "lobby" ? "Lobby" : "Again"}
            </button>
          );
        })}
      </div>
      {/* As Dialed In's who won (#63 P7): what your partner chose, and when you've chosen differently. */}
      {booth.clash ? (
        <p className="-my-1 min-h-5 text-sm font-semibold text-pink-ink">
          You both need to pick the same one
        </p>
      ) : mineReady && choice ? (
        <p className="-my-1 min-h-5 text-sm text-ink-soft">Waiting for {who}</p>
      ) : booth.ready[partner] && choice ? (
        <p className="-my-1 min-h-5 text-sm text-ink-soft">
          {choice === "lobby"
            ? `${who} wants to go back to the lobby`
            : `${who} is ready to go again`}
        </p>
      ) : null}
      <div className="w-full [&>div]:mt-0 [&>div]:pt-3">
        <DateFeedback booth={getBooth()} />
      </div>
    </section>
  );
}

// --- The glass bar (P10) ---

/**
 * In the room's glass bar: the name at the settings; then a pill per round (all 10, or a test room's 2: #85 P15), the
 * current dark, a played one faded with a dot in the colour of whoever was quicker in it (penalties included; a tie:
 * both).
 */
export function StackedBar({
  m,
  you,
  partnerName,
  colours,
  clockOffset,
  present,
}: {
  m: Game;
  you: Role;
  partnerName: string;
  colours: Colours;
  clockOffset: number;
  present: boolean;
}) {
  const { screen, i } = useShown(m, clockOffset, present);
  const partner = other(you);
  if (screen === "settings")
    return (
      <span className="rounded-full bg-foreground px-3 py-1 text-sm font-extrabold text-background">
        {STACKED_NAME}
      </span>
    );
  const them = partnerName || "Your partner";
  return (
    <ol aria-label="Rounds" className="flex flex-wrap items-center justify-center gap-1.5 text-sm">
      {Array.from({ length: shownStackedRounds(m) }, (_, k) => {
        const r = m.rounds[k];
        const done = !!r && (k < i || screen === "reveal" || screen === "won");
        const now = k === i && screen !== "won";
        const who = !done ? null : r.won === "both" ? "a tie" : r.won === you ? "You" : them;
        return (
          <li
            key={k}
            aria-current={now ? "step" : undefined}
            aria-label={`Round ${k + 1}${who ? `: ${who}` : ""}`}
            className={`flex h-7 min-w-7 items-center justify-center gap-1 rounded-full px-2 ${now ? "bg-foreground font-extrabold text-background" : "bg-secondary text-muted-foreground"}`}
          >
            <span className={done ? "opacity-60" : ""}>{k + 1}</span>
            {done && (
              <span aria-hidden className="flex -space-x-1">
                {r.won !== partner && <Dot colour={colours.mine.colour} />}
                {r.won !== you && <Dot colour={colours.theirs.colour} />}
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}
