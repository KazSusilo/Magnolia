"use client";

import {
  EARLY_PICK_MS,
  PICK_MS,
  type BoothState,
  type Role,
  type SuitState,
} from "@magnolia/shared";
import { Timer, Trophy } from "lucide-react";
import {
  useCallback,
  useEffect,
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
import { getBooth } from "@/lib/analytics";
import {
  CHOICES,
  GUESS_LABEL,
  RANKS,
  SUIT_SYMBOL,
  toCard,
  TRIAL_TITLE,
  TRIALS,
  value,
  type Card,
  type Guess,
  type Suit,
  type Trial,
} from "./cards";
import { CardBack, PlayingCard } from "./PlayingCard";

/**
 * Suit Yourself (#59; the screens: #61). The room referees everything (the deck, each card, whose turn, the 30 s);
 * this shows the room's state as the mockup did (exp/card-streak-mockups, "to a tee"): its components, CSS and
 * timings carried over, with the pretend partner and the local game replaced by what the room says. Each change the
 * room sends is played out with the mockup's animations (the deal, the turn, the sweep, the riffle), one at a time;
 * the room starts the next 30 s only once they've had time to play (SHOW_MS, P7).
 */

const NAME = "Suit Yourself";
const other = (r: Role): Role => (r === "host" ? "guest" : "host");

/** The mockup's timings (P15), as named numbers. */
const MS = {
  deal: 420,
  flipWait: 550,
  flipWaitLess: 200,
  right: 800,
  free: 1400,
  toPile: 420,
  wrong: 1300,
  sweep: 460,
  sweepStagger: 90,
  banner: 1700,
  riffle: 1700,
  riffleLess: 500,
  settle: 550,
  meet: 500,
  fanIn: 1500,
  fanInLess: 900,
  fanFlip: 900,
  fanFlipLess: 200,
  gather: 650,
  /** Your partner's pick, as the gold ring, before their card is dealt (the spec's Changes, #61). */
  ring: 300,
} as const;

type Note = { text: string; tone: "good" | "bad" | "free" | "info" };

/** The table as shown (the mockup's Game): the room's state, played out a step at a time. */
export interface Table {
  game: number;
  left: number;
  usedTop: Card | null;
  usedCount: number;
  run: Card[];
  /** The trial being asked (as the mockup: it moves on after "Right!" has shown, not when the card lands). */
  trial: number;
  /** The card being played: dealt face down to its place, then turned over. */
  pending: { card: Card; faceUp: boolean; hidden?: boolean } | null;
  turn: Role;
  starter: Role;
  rebuttal: Role | null;
  phase: "choose" | "busy" | "over";
  picked: Guess | null;
  note: Note | null;
  outcome: Role | "draw" | null;
  shuffling: boolean;
  /** A new game's fresh deck being shown and shuffled: nobody's turn yet. */
  opening: boolean;
  paused: boolean;
  /** While your partner's pick shows as the gold ring: their 30 s as they were, still shown (as the mockup). */
  heldTimer?: SuitState["timer"];
}

const fromRoom = (s: SuitState): Table => ({
  game: s.game,
  left: s.left,
  usedTop: s.usedTop ? toCard(s.usedTop) : null,
  usedCount: s.usedCount,
  run: s.run.map(toCard),
  trial: Math.min(s.run.length, 3),
  pending: null,
  turn: s.turn,
  starter: s.starter,
  rebuttal: s.rebuttal,
  phase: s.outcome ? "over" : "choose",
  picked: null,
  note: null,
  outcome: s.outcome,
  shuffling: false,
  opening: false,
  paused: s.paused,
});

/** A game just begun, watched from its start: its opening is played (not on a reload part-way through it). */
const freshGame = (s: SuitState, roomNow: number) =>
  s.picks === 0 && !!s.timer && s.timer.pausedAt === null && s.timer.startsAt - roomNow > 4000;

// (#75 P3: the table's moves fit inside the room's show times, so they keep to its game clock.)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, realMs(ms)));
const lessMotion = () =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);

/** Moves an element from where `rect` is to where it is now (a deal), or (to) from here to `rect` (to the pile). */
function glide(el: HTMLElement, rect: DOMRect, dir: "from" | "to", ms: number = MS.deal, turn = 0) {
  if (lessMotion()) return Promise.resolve();
  // (No animations to run, as in the tests' pretend browser: the same time passes.)
  if (typeof el.animate !== "function") return sleep(ms);
  const duration = realMs(ms);
  const here = el.getBoundingClientRect();
  const dx = rect.left + rect.width / 2 - (here.left + here.width / 2);
  const dy = rect.top + rect.height / 2 - (here.top + here.height / 2);
  const s = here.width ? rect.width / here.width : 1;
  const away = `translate(${dx}px, ${dy}px) scale(${s}) rotate(${turn}deg)`;
  const frames =
    dir === "from"
      ? [{ transform: away }, { transform: "none" }]
      : [{ transform: "none" }, { transform: away }];
  const moved = el
    .animate(frames, { duration, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" })
    .finished.then(
      () => undefined,
      () => undefined,
    );
  // (A hidden tab or window can pause animations, and then `finished` never comes: the game never waits longer
  // than the move itself.)
  return Promise.race([moved, new Promise((r) => setTimeout(r, duration + 150))]);
}

/** The room's clock, ticking 5 times a second (the timer, and when your choices open). */
function useRoomNow(clockOffset: number): number {
  const subscribe = useCallback((changed: () => void) => {
    const t = setInterval(changed, realMs(200));
    return () => clearInterval(t);
  }, []);
  const fifths = useSyncExternalStore(
    subscribe,
    () => Math.floor(Date.now() / realMs(200)),
    () => 0,
  );
  // (#75 P3: on the room's game clock; at real speed, this browser's fifth plus the offset.)
  return roomGameNow(clockOffset, fifths * realMs(200));
}

export interface SuitYourselfProps {
  booth: BoothState;
  you: Role;
  myName: string;
  partnerName: string;
  /** Your partner is here (P8: the clock stands still while they're away). */
  present: boolean;
  clockOffset: number;
  colours: { mine: Palette; theirs: Palette };
  cameras: { you: ReactNode; partner: ReactNode };
  headingRef?: Ref<HTMLHeadingElement>;
  /** Your pick for the current card (once): false when it couldn't be sent. */
  onPick: (seq: number, guess: Guess) => boolean;
  onContinue: () => void;
  onEnd: (choice: "again" | "lobby", ready: boolean) => void;
  /** The table as shown, for the room's bar (whose turn, the dots). */
  onTable?: (t: Table | null) => void;
}

/** How a turn is coloured: each person's colour (their camera's; the owner, round 4). */
function useTone(you: Role, colours: { mine: Palette; theirs: Palette }) {
  return (who: Role) => {
    const c = who === you ? colours.mine.colour : colours.theirs.colour;
    return {
      colour: c,
      pill: {
        background: `color-mix(in oklch, ${c} 24%, var(--card))`,
        color: "var(--foreground)",
      } as CSSProperties,
      banner: {
        background: `color-mix(in oklch, ${c} 26%, var(--card))`,
        color: "var(--foreground)",
        boxShadow: `0 0 0 3px ${c}, 0 6px 0 rgb(0 0 0 / 0.18)`,
      } as CSSProperties,
    };
  };
}

export function SuitYourself(props: SuitYourselfProps) {
  const { booth, you, partnerName: partnerFromRoom, clockOffset, colours, cameras } = props;
  const { onPick, onContinue, onEnd, onTable: onTableProp, headingRef } = props;
  const s = booth.suitYourself;
  const partnerName = partnerFromRoom || booth.names[other(you)] || "Your partner";
  const tone = useTone(you, colours);
  const roomNow = useRoomNow(clockOffset);

  const [t, setT] = useState<Table | null>(() =>
    s
      ? freshGame(s, roomGameNow(clockOffset))
        ? {
            ...fromRoom(s),
            phase: "busy",
            opening: true,
            note: { text: "A fresh deck", tone: "info" },
          }
        : fromRoom(s)
      : null,
  );
  const ref = useRef(t);
  const update = useCallback((patch: Partial<Table>) => {
    if (!ref.current) return;
    ref.current = { ...ref.current, ...patch };
    setT(ref.current);
  }, []);
  const set = useCallback((table: Table) => {
    ref.current = table;
    setT(table);
  }, []);
  // The room's state shown so far, and the latest it sent.
  const seen = useRef<SuitState | null>(null);
  const latest = useRef<SuitState | null>(s);
  /** The timeline playing now (its `gen`), or null. */
  const busy = useRef<number | null>(null);
  /** Bumped when this unmounts, so a timeline stops. */
  const gen = useRef(0);

  const deckEl = useRef<HTMLDivElement>(null);
  const usedEl = useRef<HTMLDivElement>(null);
  const pendingEl = useRef<HTMLDivElement>(null);
  const spotEl = useRef<HTMLDivElement>(null);
  const riffleEl = useRef<HTMLDivElement>(null);
  const runEls = useRef<(HTMLDivElement | null)[]>([]);
  const [banner, setBanner] = useState<{ text: string; who: Role; key: number } | null>(null);
  const [fan, setFan] = useState<"in" | "flip" | "gather" | null>(null);
  const bannerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onTable = useRef(onTableProp);
  useEffect(() => {
    onTable.current = onTableProp;
  });
  useEffect(() => {
    onTable.current?.(t);
  }, [t]);
  useEffect(
    () => () => {
      // (Gone, or React's strict mode trying it twice, as the dev server does: the timeline stops, and coming back
      // plays the room's state again from the start, instead of thinking it's already shown.)
      gen.current++;
      seen.current = null;
      busy.current = null;
      setFan(null);
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
      onTable.current?.(null);
    },
    [],
  );

  // (Each change from the room, played out in order: see the loop at the end.)
  const direct = async () => {
    const n = gen.current;
    const alive = () => gen.current === n;

    const showBanner = (who: Role, rebuttal: Role | null) => {
      const text =
        rebuttal === who
          ? who === you
            ? "Your rebuttal"
            : `${partnerName}'s rebuttal`
          : who === you
            ? "Your turn"
            : `${partnerName}'s turn`;
      setBanner({ text, who, key: Date.now() });
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
      bannerTimer.current = setTimeout(() => setBanner(null), MS.banner);
    };

    /** The riffle, then the shuffled deck glides from the middle into its place (no jump). */
    const riffleAndSettle = async () => {
      await sleep(lessMotion() ? MS.riffleLess : MS.riffle);
      if (!alive()) return false;
      if (riffleEl.current && deckEl.current)
        await glide(riffleEl.current, deckEl.current.getBoundingClientRect(), "to", MS.settle);
      return alive();
    };

    const shuffle = async (to: SuitState) => {
      update({ note: { text: "Shuffling the deck", tone: "info" } });
      // The used pile and what's left of the deck meet in the middle, are shuffled, and go back to the deck's place.
      const spot = spotEl.current?.getBoundingClientRect();
      if (spot)
        await Promise.all(
          [usedEl.current, deckEl.current]
            .filter((el): el is HTMLDivElement => !!el)
            .map((el) => glide(el, spot, "to", MS.meet)),
        );
      if (!alive()) return false;
      update({ usedTop: null, usedCount: 0, shuffling: true });
      usedEl.current?.getAnimations?.().forEach((a) => a.cancel());
      deckEl.current?.getAnimations?.().forEach((a) => a.cancel());
      if (!(await riffleAndSettle())) return false;
      update({ left: to.left, shuffling: false, note: null });
      return true;
    };

    /** The next turn, as the room says: a reshuffle first if it did one, then the banner. */
    const startTurn = async (from: SuitState, to: SuitState) => {
      update({
        turn: to.turn,
        starter: to.starter,
        rebuttal: to.rebuttal,
        run: [],
        trial: 0,
        pending: null,
        picked: null,
        phase: "busy",
      });
      if (to.shuffles > from.shuffles && !(await shuffle(to))) return;
      if (!alive()) return;
      showBanner(to.turn, to.rebuttal);
      update({
        phase: "choose",
        note: null,
        left: to.left,
        usedTop: to.usedTop ? toCard(to.usedTop) : null,
        usedCount: to.usedCount,
        paused: to.paused,
      });
    };

    /** The run (and the card just played) onto the used pile, one after another, at the pile's own tilt. */
    const sweep = async (from: SuitState) => {
      const cur = ref.current!;
      const to = usedEl.current?.getBoundingClientRect();
      const els = [...runEls.current.slice(0, cur.run.length), pendingEl.current].filter(
        (e): e is HTMLDivElement => !!e,
      );
      if (to)
        await Promise.all(
          els.map((el, i) =>
            sleep(i * MS.sweepStagger).then(() => glide(el, to, "to", MS.sweep, -2)),
          ),
        );
      if (!alive()) return;
      const cards = [...cur.run, ...(cur.pending ? [cur.pending.card] : [])];
      update({
        usedTop: cards.at(-1) ?? cur.usedTop,
        usedCount: from.usedCount + cards.length,
        run: [],
        pending: null,
      });
    };

    const opening = async (to: SuitState) => {
      set({
        ...fromRoom(to),
        phase: "busy",
        opening: true,
        note: { text: "A fresh deck", tone: "info" },
      });
      setFan("in");
      await sleep(lessMotion() ? MS.fanInLess : MS.fanIn);
      if (!alive()) return;
      setFan("flip");
      await sleep(lessMotion() ? MS.fanFlipLess : MS.fanFlip);
      if (!alive()) return;
      setFan("gather");
      await sleep(lessMotion() ? 0 : MS.gather);
      if (!alive()) return;
      update({ shuffling: true, note: { text: "Shuffling", tone: "info" } });
      setFan(null);
      if (!(await riffleAndSettle())) return;
      update({ shuffling: false, opening: false, note: null });
      showBanner(to.turn, to.rebuttal);
      update({ phase: "choose" });
    };

    /** One pick, as the room judged it: the ring, the deal, the turn over, then right, a free pass or a miss. */
    const playPick = async (from: SuitState, to: SuitState) => {
      const last = to.last!;
      const card = toCard(last.card);
      const byYou = last.by === you;
      update({
        phase: "busy",
        picked: last.guess,
        note: last.timedOut ? { text: "Time's up", tone: "info" } : null,
        heldTimer: byYou ? null : from.timer,
      });
      // (Your partner's pick: the gold ring first, their timer still showing, then their card. Yours, or the room's
      // for you at time's up, as in the mockup: the deck's count drops at once and the card is dealt.)
      if (byYou) update({ left: from.left - 1 });
      else {
        await sleep(MS.ring);
        update({ heldTimer: null });
      }
      if (!alive()) return;
      update({ pending: { card, faceUp: false, hidden: true }, left: from.left - 1 });
      await sleep(30);
      if (!alive()) return;
      // The deal starts (at the deck) before the card is shown, so it never flashes in its place first.
      const dealt =
        pendingEl.current && deckEl.current
          ? glide(pendingEl.current, deckEl.current.getBoundingClientRect(), "from", MS.deal)
          : Promise.resolve();
      update({ pending: { card, faceUp: false } });
      await dealt;
      if (!alive()) return;
      update({ pending: { card, faceUp: true } });
      await sleep(lessMotion() ? MS.flipWaitLess : MS.flipWait);
      if (!alive()) return;

      if (last.verdict === "right") {
        const run = [...ref.current!.run, card];
        update({ run, pending: null, note: { text: "Right!", tone: "good" } });
        await sleep(MS.right);
        if (!alive()) return;
        if (to.outcome) {
          update({ phase: "over", outcome: to.outcome, note: null, picked: null });
          return;
        }
        if (run.length === TRIALS.length) {
          // The starter finished first: the run goes to the used pile; the other gets one run to tie.
          await sweep(from);
          if (!alive()) return;
          await startTurn(from, to);
          return;
        }
        update({ trial: run.length, phase: "choose", picked: null, note: null });
        return;
      }
      if (last.verdict === "free") {
        update({ note: { text: "Go again", tone: "free" } });
        await sleep(MS.free);
        if (!alive()) return;
        if (pendingEl.current && usedEl.current)
          await glide(pendingEl.current, usedEl.current.getBoundingClientRect(), "to", MS.toPile);
        if (!alive()) return;
        update({
          usedTop: card,
          usedCount: to.usedCount,
          pending: null,
          phase: "choose",
          picked: null,
          note: null,
        });
        return;
      }
      // Wrong: the whole run goes to the used pile, and it's the other person's turn.
      update({ note: { text: byYou ? "Missed" : `${partnerName} missed`, tone: "bad" } });
      await sleep(MS.wrong);
      if (!alive()) return;
      await sweep(from);
      if (!alive()) return;
      if (to.outcome) {
        update({ phase: "over", outcome: to.outcome, note: null, picked: null });
        return;
      }
      await startTurn(from, to);
    };

    // One change at a time, in order; more than one waiting (a slow connection): straight to the latest (P8).
    if (busy.current === n) return;
    busy.current = n;
    try {
      while (alive() && latest.current && latest.current !== seen.current) {
        const from = seen.current;
        const to = latest.current;
        seen.current = to;
        if (!from || to.game !== from.game) {
          if (freshGame(to, roomGameNow(clockOffset))) await opening(to);
          else set(fromRoom(to));
        } else if (to.picks === from.picks + 1 && to.last) {
          await playPick(from, to);
        } else if (to.picks === from.picks) {
          // (Nothing played: a pause, Continue, or the clock standing still or carrying on.)
          update({ paused: to.paused });
        } else {
          set(fromRoom(to));
        }
      }
    } finally {
      if (busy.current === n) busy.current = null;
    }
  };

  useEffect(() => {
    latest.current = s;
    void direct();
    // (Only when the room says something new; the loop reads the rest from refs.)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s]);

  if (!s || !t) return null;
  const trial = TRIALS[t.trial]!;
  const yours = t.turn === you;
  const timer = s.timer;
  const clockRunning = !!timer && timer.pausedAt === null;
  const canPick =
    yours &&
    t.phase === "choose" &&
    !t.opening &&
    !t.paused &&
    !s.paused &&
    clockRunning &&
    roomNow >= timer!.startsAt - EARLY_PICK_MS;
  const shownTimer = t.heldTimer ?? timer;
  const showTimer =
    (t.phase === "choose" || !!t.heldTimer) && !t.outcome && !t.paused && !s.paused && !!shownTimer;

  // Your pick: the gold ring at once, sent once; if the room doesn't take it (nothing changes), you can pick again.
  const pick = (guess: Guess) => {
    const room = latest.current;
    if (!room || !canPick) return;
    update({ picked: guess, phase: "busy" });
    if (!onPick(room.picks, guess)) {
      update({ picked: null, phase: "choose" });
      return;
    }
    const at = room.picks;
    setTimeout(() => {
      if (seen.current?.picks === at && ref.current?.phase === "busy" && busy.current === null)
        update({ picked: null, phase: "choose" });
    }, 3000);
  };

  return (
    <div
      data-testid="suit-yourself"
      // (Narrower than the mockup's three columns: the two cameras side by side, small, with the table under them.)
      className="mt-6 grid w-full grid-cols-2 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_minmax(0,1fr)]"
    >
      <h1 ref={headingRef} tabIndex={-1} className="sr-only">
        {NAME}
      </h1>
      <Camera
        testId="sy-camera-you"
        className="max-w-48 justify-self-end lg:max-w-none lg:justify-self-stretch"
        colour={colours.mine.colour}
        active={yours && !t.outcome && !t.opening}
      >
        {cameras.you}
      </Camera>

      <section
        aria-label={NAME}
        className={`relative order-last col-span-2 overflow-hidden p-5 sm:p-6 lg:order-none lg:col-span-1 ${panel}`}
      >
        {/* The deck and the used pile (only its top card shows: remember the rest). */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col items-center gap-1.5">
            <div ref={deckEl} data-testid="sy-deck" className="relative w-20 sm:w-24">
              <DeckStack count={t.left} shuffling={t.shuffling || t.opening} />
              <span className="absolute -right-2 -bottom-2 grid min-w-8 place-items-center rounded-full bg-secondary px-2 py-1 text-xs font-black shadow-[0_2px_0_var(--edge)]">
                {t.shuffling || t.opening ? "…" : t.left}
              </span>
            </div>
            <span className="text-xs font-bold text-ink-soft">Deck</span>
          </div>

          <div className="flex min-w-0 flex-1 flex-col items-center justify-center self-center text-center">
            <span className="text-xs font-bold tracking-wide text-ink-soft uppercase">{NAME}</span>
            <ValueRow wrap marks={trial === "higher-lower" || trial === "in-out" ? t.run : []} />
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <div ref={usedEl} data-testid="sy-used" className="relative aspect-[5/7] w-20 sm:w-24">
              {t.usedCount > 1 && (
                <div className="absolute inset-0 translate-x-[3px] translate-y-[3px] rotate-3 rounded-[10%/7%] bg-white/70 shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.12)]" />
              )}
              {t.usedTop ? (
                <PlayingCard
                  key={`${t.usedCount}`}
                  card={t.usedTop}
                  faceUp
                  className="absolute inset-0 -rotate-2"
                />
              ) : (
                <div className="size-full rounded-[10%/7%] border-2 border-dashed border-edge" />
              )}
            </div>
            <span className="text-xs font-bold text-ink-soft">Used</span>
          </div>
        </div>

        {/* The run: four places, one per trial. */}
        <ol aria-label="The run" className="mt-6 grid grid-cols-4 gap-3 sm:gap-4">
          {TRIALS.map((tr, i) => {
            const kept = t.run[i];
            const here = i === t.trial && t.run.length === i && !t.outcome && !t.opening;
            return (
              <li key={tr} className="flex flex-col items-center gap-2">
                <div
                  className={`relative aspect-[5/7] w-full max-w-28 rounded-[10%/7%] transition-shadow ${
                    kept || (here && t.pending) ? "" : "border-2 border-dashed border-edge"
                  } ${here && !t.pending ? "shadow-[0_0_0_3px_var(--primary)]" : ""}`}
                >
                  {kept && (
                    <PlayingCard
                      ref={(el) => {
                        runEls.current[i] = el;
                      }}
                      card={kept}
                      faceUp
                      className="absolute inset-0"
                    />
                  )}
                  {here && t.pending && (
                    <PlayingCard
                      key={`${t.pending.card.rank}-${t.pending.card.suit}`}
                      ref={pendingEl}
                      card={t.pending.card}
                      faceUp={t.pending.faceUp}
                      className={`absolute inset-0 z-10 ${t.note?.tone === "bad" ? "cs-shake" : ""}`}
                      style={{ visibility: t.pending.hidden ? "hidden" : "visible" }}
                    />
                  )}
                </div>
                <span
                  className={`text-center text-xs font-bold ${i < t.run.length ? "text-foreground" : "text-ink-soft"}`}
                >
                  <SlotSymbols i={i} />
                </span>
              </li>
            );
          })}
        </ol>

        {/* What's happening, and the choices. */}
        <div
          key={`${t.turn}-${t.rebuttal ?? ""}-${t.outcome ?? ""}`}
          className="cs-fade mt-6 flex min-h-40 flex-col items-center gap-3"
        >
          {t.outcome ? (
            <Outcome
              outcome={t.outcome}
              you={you}
              partnerName={partnerName}
              booth={booth}
              onEnd={onEnd}
            />
          ) : (
            <>
              <div className="flex h-11 items-center justify-center">
                {t.note ? (
                  <span
                    key={t.note.text}
                    aria-live="polite"
                    className={`cs-pop rounded-full px-5 py-1.5 text-lg font-black shadow-[0_3px_0_rgb(0_0_0/0.12)] ${
                      t.note.tone === "good"
                        ? "bg-[var(--cs-right-bg)] text-[var(--cs-right-ink)]"
                        : t.note.tone === "bad"
                          ? "bg-pink-tint text-pink-ink"
                          : t.note.tone === "free"
                            ? "bg-primary text-primary-foreground"
                            : "bg-secondary text-foreground"
                    }`}
                  >
                    {t.note.text}
                  </span>
                ) : (
                  <p className="text-center text-xl font-black" aria-live="polite">
                    {t.paused || s.paused
                      ? "Paused"
                      : t.shuffling
                        ? "Shuffling…"
                        : yours
                          ? TRIAL_TITLE[trial]
                          : t.picked
                            ? ""
                            : `${partnerName} is choosing…`}
                  </p>
                )}
              </div>
              {(t.paused || s.paused) && t.phase === "choose" ? (
                <button type="button" className={button.primary} onClick={onContinue}>
                  Continue
                </button>
              ) : (
                !t.opening && (
                  <Choices
                    trial={trial}
                    picked={t.picked}
                    disabled={!canPick}
                    watching={!yours}
                    onPick={pick}
                  />
                )
              )}
              {showTimer && shownTimer && (
                <TimerBar
                  key={`${shownTimer.startsAt}-${shownTimer.pausedAt ?? ""}`}
                  timer={shownTimer}
                  roomNow={roomNow}
                />
              )}
            </>
          )}
        </div>

        {fan && <Fan phase={fan} />}
        {/* Where the shuffle happens (measured even when empty). */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-24 flex justify-center"
        >
          <div ref={spotEl} className="aspect-[5/7] w-28" />
        </div>
        {t.shuffling && (
          <div className="pointer-events-none absolute inset-x-0 top-24 z-30 flex justify-center">
            <div ref={riffleEl} className="relative aspect-[5/7] w-28">
              {Array.from({ length: 10 }, (_, i) => (
                <div
                  key={i}
                  className={`absolute inset-0 ${i % 2 ? "cs-riffle-r" : "cs-riffle-l"}`}
                  style={{ animationDelay: `${i * 40}ms`, zIndex: i }}
                >
                  <CardBack className="shadow-[0_2px_4px_rgb(0_0_0/0.25)]" />
                </div>
              ))}
            </div>
          </div>
        )}
        {banner && (
          <div
            key={banner.key}
            className="pointer-events-none absolute inset-0 z-20 grid place-items-center"
          >
            <span
              className="cs-banner rounded-[22px] px-8 py-4 text-3xl font-black shadow-[0_6px_0_rgb(0_0_0/0.18)]"
              style={tone(banner.who).banner}
            >
              {banner.text}
            </span>
          </div>
        )}
      </section>

      <Camera
        testId="sy-camera-partner"
        className="max-w-48 justify-self-start lg:max-w-none lg:justify-self-stretch"
        colour={colours.theirs.colour}
        active={!yours && !t.outcome && !t.opening}
      >
        {cameras.partner}
      </Camera>
    </div>
  );
}

/** The new deck, face up in order, fanned across the table; every card turns over; then they gather in the middle. */
function Fan({ phase }: { phase: "in" | "flip" | "gather" }) {
  const cards = SUITS_ORDER.flatMap((suit) => RANKS.map((rank) => ({ rank, suit })));
  const gather = phase === "gather";
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-6 z-30 flex h-72 justify-center"
    >
      <div className="relative h-full w-14">
        {cards.map((c, i) => {
          const angle = (i - 25.5) * 2.7;
          return (
            <div
              key={`${c.rank}-${c.suit}`}
              className="absolute bottom-0 left-0 w-14 transition-transform duration-500 ease-in-out motion-reduce:transition-none"
              style={{
                transformOrigin: "50% 260%",
                // (Gathered: the same place and size as the shuffle's stack, so the riffle carries straight on.)
                transform: gather ? "translate(0px, 67px) scale(2)" : `rotate(${angle}deg)`,
                transitionDelay: `${gather ? (51 - i) * 3 : i * 10}ms`,
                animation: phase === "in" ? `cs-pop 0.3s ${i * 10}ms both` : undefined,
              }}
            >
              <PlayingCard
                card={c}
                faceUp={phase === "in"}
                style={{ transitionDelay: `${i * 8}ms` }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
const SUITS_ORDER = ["spades", "hearts", "clubs", "diamonds"] as const;

/** The places' labels as symbols (the owner, round 4): the two (or four) choices, between bars. */
function SlotSymbols({ i }: { i: number }) {
  const bar = <span className="mx-1 text-ink-soft/60">|</span>;
  if (i === 0)
    return (
      <span className="text-sm">
        <span className="text-[var(--cs-red)]">♥♦</span>
        {bar}
        <span>♣♠</span>
      </span>
    );
  if (i === 1) return <span className="text-sm">↑{bar}↓</span>;
  if (i === 2) return <span className="text-sm">→←{bar}←→</span>;
  return (
    <span className="text-sm">
      <span className="text-[var(--cs-red)]">♥</span>
      {bar}
      <span className="text-[var(--cs-red)]">♦</span>
      {bar}♣{bar}♠
    </span>
  );
}

/** The bar's middle (P13): whose turn it is, and their streak: passed trials filled, the one they're on ringed. */
export function SuitYourselfBar({
  t,
  you,
  partnerName,
  colours,
}: {
  t: Table | null;
  you: Role;
  partnerName: string;
  colours: { mine: Palette; theirs: Palette };
}) {
  const tone = useTone(you, colours);
  const inner = !t ? null : t.opening ? (
    <span className="rounded-full bg-secondary px-4 py-2 text-sm font-black">New game</span>
  ) : t.outcome ? (
    <span className="rounded-full bg-secondary px-4 py-2 text-sm font-black">
      {t.outcome === "draw" ? "Draw" : t.outcome === you ? "You win" : `${partnerName} wins`}
    </span>
  ) : (
    <TurnPill t={t} you={you} partnerName={partnerName} tone={tone(t.turn)} />
  );
  return <div data-testid="sy-bar">{inner}</div>;
}

function TurnPill({
  t,
  you,
  partnerName,
  tone,
}: {
  t: Table;
  you: Role;
  partnerName: string;
  tone: ReturnType<ReturnType<typeof useTone>>;
}) {
  return (
    <div className="flex items-center gap-3">
      <span
        className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-black transition-colors"
        style={tone.pill}
      >
        <span className="size-2.5 rounded-full" style={{ background: tone.colour }} />
        {t.turn === you ? "Your turn" : `${partnerName}'s turn`}
        {t.rebuttal === t.turn && (
          <span className="rounded-full bg-card/80 px-2 py-0.5 text-xs text-foreground">
            Rebuttal
          </span>
        )}
      </span>
      <span
        role="img"
        className="flex items-center gap-1.5"
        aria-label={`Trial ${t.run.length + 1} of 4`}
      >
        {TRIALS.map((tr, i) => {
          const passed = i < t.run.length;
          const on = i === t.run.length;
          return (
            <span
              key={tr}
              data-dot={passed ? "passed" : on ? "current" : "next"}
              className={`rounded-full transition-all ${on ? "size-3.5" : "size-3"} ${passed || on ? "" : "bg-secondary shadow-[inset_0_0_0_2px_var(--border)]"}`}
              style={
                passed
                  ? { background: tone.colour }
                  : on
                    ? { background: "var(--card)", boxShadow: `inset 0 0 0 3px ${tone.colour}` }
                    : undefined
              }
            />
          );
        })}
      </span>
    </div>
  );
}

/**
 * A camera, as in the room, portrait. Whose turn (the owner, round 5): it lifts a little, and a light runs slowly
 * round its colour ring (5 s a lap); talking still pulses the ring itself.
 */
function Camera({
  testId,
  className = "",
  colour,
  active,
  children,
}: {
  testId: string;
  className?: string;
  colour: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      data-turn={String(active)}
      className={`relative w-full transition-transform duration-500 ease-out motion-reduce:transition-none ${className} ${active ? "-translate-y-1.5 scale-[1.03]" : ""}`}
    >
      {active && (
        <div aria-hidden className="absolute -inset-[11px] overflow-hidden rounded-[33px]">
          <div
            className="cs-sweep absolute top-1/2 left-1/2 aspect-square w-[160%]"
            style={{
              background: `conic-gradient(from 0deg, transparent, ${colour} 10%, white 16%, ${colour} 22%, transparent 34%, transparent)`,
            }}
          />
        </div>
      )}
      {/* (Solid behind the camera, as the mockup's: the light only shows round its ring.) */}
      <div className="relative aspect-[3/4] w-full rounded-[22px] bg-card">{children}</div>
    </div>
  );
}

/** The deck: a stack whose thickness follows the cards left; empty while shuffling. */
function DeckStack({ count, shuffling }: { count: number; shuffling: boolean }) {
  if (shuffling)
    return (
      <div className="aspect-[5/7] w-full rounded-[10%/7%] border-2 border-dashed border-edge" />
    );
  const layers = Math.max(count ? 1 : 0, Math.ceil(count / 9));
  return (
    <div className="relative aspect-[5/7] w-full">
      {count === 0 && (
        <div className="size-full rounded-[10%/7%] border-2 border-dashed border-edge" />
      )}
      {Array.from({ length: layers }, (_, i) => (
        <div
          key={i}
          className="absolute inset-0"
          style={{
            transform: `translate(${(layers - 1 - i) * 0.9}px, ${(layers - 1 - i) * 1.1}px)`,
          }}
        >
          <CardBack className="shadow-[0_1px_2px_rgb(0_0_0/0.3)]" />
        </div>
      ))}
    </div>
  );
}

/** The cards' values in order (the owner: show the row, not "Ace is high"); the run's cards marked. */
function ValueRow({ marks, wrap = false }: { marks: readonly Card[]; wrap?: boolean }) {
  const marked = new Set(marks.map(value));
  return (
    <div className="mt-2 flex flex-col items-center gap-1">
      <div
        className={`flex justify-center gap-0.5 ${wrap ? "flex-wrap" : ""}`}
        aria-label="Card values, lowest to highest: 2 to Ace"
      >
        {RANKS.map((r, i) => (
          <span
            key={r}
            data-marked={String(marked.has(i))}
            className={`grid h-6 min-w-6 place-items-center rounded-md px-1 text-xs font-black transition-colors ${
              marked.has(i) ? "bg-primary text-primary-foreground" : "bg-secondary text-ink-soft"
            }`}
          >
            {r}
          </span>
        ))}
      </div>
      <span className="text-[10px] font-bold text-ink-soft">lowest → highest</span>
    </div>
  );
}

const SUIT_TINT: Record<Suit, string> = {
  hearts: "text-[var(--cs-red)]",
  diamonds: "text-[var(--cs-red)]",
  clubs: "text-[var(--cs-black)]",
  spades: "text-[var(--cs-black)]",
};

function Choices({
  trial,
  picked,
  disabled,
  watching,
  onPick,
}: {
  trial: Trial;
  picked: Guess | null;
  disabled: boolean;
  watching: boolean;
  onPick: (g: Guess) => void;
}) {
  const icon = (c: Guess): ReactNode => {
    if (c === "red") return <span className="text-[var(--cs-red)]">♥♦</span>;
    if (c === "black") return <span className="text-foreground">♣♠</span>;
    if (c === "higher") return "↑";
    if (c === "lower") return "↓";
    if (c === "between") return "→←";
    if (c === "outside") return "←→";
    const red = c === "hearts" || c === "diamonds";
    return (
      <span className={`text-2xl ${red ? SUIT_TINT[c as Suit] : "text-foreground"}`}>
        {SUIT_SYMBOL[c as Suit]}
      </span>
    );
  };
  return (
    <div
      data-testid="sy-choices"
      className={`grid w-full max-w-md gap-3 ${CHOICES[trial].length === 4 ? "grid-cols-4" : "grid-cols-2"}`}
    >
      {CHOICES[trial].map((c) => {
        const on = picked === c;
        return (
          <button
            key={c}
            type="button"
            disabled={disabled && !on}
            aria-pressed={on}
            onClick={() => !disabled && onPick(c)}
            // A pick shows as the gold ring (the owner, round 5).
            style={
              on
                ? {
                    boxShadow:
                      "0 0 0 4px var(--cs-gold), 0 0 18px rgb(255 212 59 / 0.6), 0 4px 0 var(--edge)",
                  }
                : undefined
            }
            className={`press shrink flex flex-col items-center gap-1 rounded-[20px] px-3 py-3 text-base font-extrabold ${
              on ? "bg-card" : "bg-card shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)]"
            } ${watching && !on ? "opacity-60" : ""} ${on && watching ? "pointer-events-none" : ""}`}
          >
            <span className="text-lg leading-none">{icon(c)}</span>
            <span className={CHOICES[trial].length === 4 ? "text-xs" : ""}>{GUESS_LABEL[c]}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The 30 s on the room's clock (P7): drains smoothly, yellow, red for the last 5; still while someone's away. */
function TimerBar({ timer, roomNow }: { timer: NonNullable<SuitState["timer"]>; roomNow: number }) {
  const at = timer.pausedAt ?? roomNow;
  const leftMs = timer.startsAt + PICK_MS - at;
  const left = Math.max(0, Math.min(PICK_MS / 1000, Math.ceil(leftMs / 1000)));
  // How far in it already is (or how long until it starts): the drain starts from there.
  // (#75 P3: game seconds, drawn in real ones.)
  const [delay] = useState(() => realMs((leftMs - PICK_MS) / 1000));
  const low = left <= 5;
  return (
    <div
      data-testid="sy-timer"
      data-low={String(low)}
      className="flex w-full max-w-md items-center gap-2"
      aria-label={`${left} seconds left`}
    >
      <Timer aria-hidden className="size-4 text-ink-soft" />
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-secondary">
        <div
          className={`cs-drain h-full origin-left rounded-full transition-colors duration-500 ${low ? "bg-[var(--cs-low)]" : "bg-primary"}`}
          style={{
            animationDuration: `${realMs(PICK_MS / 1000)}s`,
            animationDelay: `${delay}s`,
            animationPlayState: timer.pausedAt === null ? "running" : "paused",
          }}
        />
      </div>
      <span
        className={`w-8 text-right text-sm font-black tabular-nums ${low ? "text-[var(--cs-low)]" : ""}`}
      >
        {left}s
      </span>
    </div>
  );
}

/** Who won (P9, P14): the trophy and one line; Lobby (lilac) and Again (yellow, and still yellow when pressed). */
function Outcome({
  outcome,
  you,
  partnerName,
  booth,
  onEnd,
}: {
  outcome: Role | "draw";
  you: Role;
  partnerName: string;
  booth: BoothState;
  onEnd: (choice: "again" | "lobby", ready: boolean) => void;
}) {
  const mine = booth.ready[you] ? booth.choice : null;
  // What your partner chose, before you have (the photobooth's Done screen's words).
  const theirs = !mine && booth.ready[other(you)] ? booth.choice : null;
  return (
    <div className="cs-pop flex flex-col items-center gap-3 text-center">
      {/* (Compact, so "How was your date?" fits on a 1200 x 800 screen too.) */}
      <h2 className="flex items-center gap-2 text-3xl font-black">
        <Trophy aria-hidden className="size-8 text-primary-edge" />
        {outcome === "draw" ? "Draw!" : outcome === you ? "You win!" : `${partnerName} wins!`}
      </h2>
      <div className="grid w-72 grid-cols-2 gap-2">
        {(["lobby", "again"] as const).map((c) => {
          const pressed = mine === c;
          const yellow = c === "again";
          return (
            <button
              key={c}
              type="button"
              aria-pressed={pressed}
              data-look={yellow ? "yellow" : "lilac"}
              onClick={() => onEnd(c, !pressed)}
              className={`${yellow ? button.primary : button.secondary} h-11 w-full min-w-0 justify-center px-3`}
            >
              {pressed ? "Not yet" : c === "lobby" ? "Lobby" : "Again"}
            </button>
          );
        })}
      </div>
      {booth.clash ? (
        <p className="-my-1 min-h-5 text-sm font-semibold text-pink-ink">
          You both need to pick the same one
        </p>
      ) : (
        <p className="-my-1 min-h-5 text-sm text-ink-soft">
          {mine
            ? `Waiting for ${partnerName}`
            : theirs === "lobby"
              ? `${partnerName} wants to go back to the lobby`
              : theirs === "again"
                ? `${partnerName} is ready to go again`
                : ""}
        </p>
      )}
      <div className="w-full [&>div]:mt-0 [&>div]:pt-3">
        <DateFeedback booth={getBooth()} />
      </div>
    </div>
  );
}
