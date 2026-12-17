"use client";

// MOCKUP (exp/card-streak-mockups): Card Streak, played in this browser against a pretend partner ("Alex"), so the
// screens, the turns and the animations can be tried before the spec. The real game will be run by the room.
import { LogOut, Timer, Trophy } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { button, panel } from "@/components/ui/styles";
import { ThemeToggle } from "@/features/theme/theme";
import { DateFeedback } from "@/features/photobooth/DateFeedback";
import { JUMP_EVENT, useMockup } from "@/features/mockup/mockup";
import {
  CHOICES,
  freshDeck,
  GUESS_LABEL,
  judge,
  MOST_CARDS_A_RUN,
  partnerGuess,
  RANKS,
  SUIT_SYMBOL,
  TRIAL_TITLE,
  TRIALS,
  value,
  type Card,
  type Guess,
  type Suit,
  type Trial,
} from "./deck";
import { CardBack, PlayingCard, type Look } from "./PlayingCard";

type Who = "you" | "partner";
const PARTNER = "Alex";
const other = (w: Who): Who => (w === "you" ? "partner" : "you");
const nameOf = (w: Who) => (w === "you" ? "You" : PARTNER);
const TURN_SECONDS = 30;
let firstJump: string | null = null;

interface Game {
  deck: Card[];
  used: Card[];
  run: Card[];
  /** The card being played: dealt face down to its slot, then turned over. */
  pending: { card: Card; faceUp: boolean; hidden?: boolean } | null;
  trial: number;
  turn: Who;
  starter: Who;
  /** Who is on their rebuttal (the other finished first): one run to tie. */
  rebuttal: Who | null;
  phase: "choose" | "busy" | "over";
  picked: Guess | null;
  note: { text: string; tone: "good" | "bad" | "free" | "info" } | null;
  outcome: Who | "draw" | null;
  shuffling: boolean;
  /** A new game's fresh deck being shown and shuffled: nobody's turn yet. */
  opening: boolean;
  timedOut: boolean;
}

const newGame = (starter: Who): Game => ({
  deck: freshDeck(),
  used: [],
  run: [],
  pending: null,
  trial: 0,
  turn: starter,
  starter,
  rebuttal: null,
  phase: "choose",
  picked: null,
  note: null,
  outcome: null,
  shuffling: false,
  opening: false,
  timedOut: false,
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const lessMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Moves an element from where `from` is to where it is now (a deal), or (to) from here to `to` (to the pile). */
function glide(el: HTMLElement, rect: DOMRect, dir: "from" | "to", ms = 420, turn = 0) {
  if (lessMotion()) return Promise.resolve();
  const here = el.getBoundingClientRect();
  const dx = rect.left + rect.width / 2 - (here.left + here.width / 2);
  const dy = rect.top + rect.height / 2 - (here.top + here.height / 2);
  const s = rect.width / here.width;
  const away = `translate(${dx}px, ${dy}px) scale(${s}) rotate(${turn}deg)`;
  const frames = dir === "from" ? [{ transform: away }, { transform: "none" }] : [{ transform: "none" }, { transform: away }];
  return el
    .animate(frames, { duration: ms, easing: "cubic-bezier(.2,.7,.3,1)", fill: "forwards" })
    .finished.then(() => undefined);
}

export function CardStreakGame() {
  // Locked in (round 3): the Magnolia table, cards left shown, the 30 s timer, a banner on each turn.
  const look = "magnolia" as Look;
  const showCount = true;
  const timerOn = true;
  const bannerOn = true;
  const name = "Suit Yourself";
  const tone = useTone();
  const valuesInMiddle = useMockup("values") === "middle";

  const [g, setG] = useState<Game>(() => newGame("you"));
  const ref = useRef(g);
  const update = useCallback((next: Partial<Game> | ((s: Game) => Partial<Game>)) => {
    const patch = typeof next === "function" ? next(ref.current) : next;
    ref.current = { ...ref.current, ...patch };
    setG(ref.current);
  }, []);
  /** Each new game (or jump) bumps this, so an old game's timeline stops. */
  const gen = useRef(0);
  const alive = (n: number) => gen.current === n;

  const deckEl = useRef<HTMLDivElement>(null);
  const usedEl = useRef<HTMLDivElement>(null);
  const pendingEl = useRef<HTMLDivElement>(null);
  const spotEl = useRef<HTMLDivElement>(null);
  const riffleEl = useRef<HTMLDivElement>(null);
  const runEls = useRef<(HTMLDivElement | null)[]>([]);
  const [banner, setBanner] = useState<{ text: string; key: number } | null>(null);
  const [fan, setFan] = useState<"in" | "flip" | "gather" | null>(null);
  const slotLabels = true; // Locked in (round 5): symbols.
  const [deadline, setDeadline] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const showBanner = (text: string) => {
    setBanner({ text, key: Date.now() });
    setTimeout(() => setBanner(null), 1700);
  };

  /** The riffle, then the shuffled deck glides from the middle into its place (no jump). */
  const riffleAndSettle = async (n: number) => {
    await sleep(lessMotion() ? 500 : 1700);
    if (!alive(n)) return false;
    if (riffleEl.current && deckEl.current)
      await glide(riffleEl.current, deckEl.current.getBoundingClientRect(), "to", 550);
    if (!alive(n)) return false;
    return true;
  };

  const shuffle = async (n: number) => {
    update({ note: { text: "Shuffling the deck", tone: "info" } });
    // The used pile and what's left of the deck meet in the middle, are shuffled, and go back to the deck's place.
    const spot = spotEl.current?.getBoundingClientRect();
    if (spot)
      await Promise.all(
        [usedEl.current, deckEl.current]
          .filter((el): el is HTMLDivElement => !!el)
          .map((el) => glide(el, spot, "to", 500)),
      );
    if (!alive(n)) return false;
    update({ used: [], shuffling: true });
    usedEl.current?.getAnimations().forEach((a) => a.cancel());
    deckEl.current?.getAnimations().forEach((a) => a.cancel());
    if (!(await riffleAndSettle(n))) return false;
    update({ deck: freshDeck(), shuffling: false, note: null });
    return true;
  };

  /** The start of someone's turn: shuffle first if a full run (10 cards at most) might not fit. */
  const startTurn = async (who: Who, n: number, rebuttal = ref.current.rebuttal, keep = false) => {
    update(keep ? { phase: "busy", rebuttal } : { turn: who, trial: 0, run: [], pending: null, picked: null, phase: "busy", rebuttal });
    if (ref.current.deck.length < MOST_CARDS_A_RUN && !(await shuffle(n))) return;
    if (!alive(n)) return;
    if (bannerOn)
      showBanner(
        rebuttal === who
          ? who === "you"
            ? "Your rebuttal"
            : `${PARTNER}'s rebuttal`
          : who === "you"
            ? "Your turn"
            : `${PARTNER}'s turn`,
      );
    update({ phase: "choose", note: null, timedOut: false });
  };

  const sweep = async (n: number) => {
    const to = usedEl.current?.getBoundingClientRect();
    const els = [...runEls.current.slice(0, ref.current.run.length), pendingEl.current].filter(
      (e): e is HTMLDivElement => !!e,
    );
    if (to)
      await Promise.all(
        els.map((el, i) => sleep(i * 90).then(() => glide(el, to, "to", 460, -2))),
      );
    if (!alive(n)) return;
    const s = ref.current;
    update({ used: [...s.used, ...s.run, ...(s.pending ? [s.pending.card] : [])], run: [], pending: null });
  };

  const play = async (guess: Guess, timedOut = false) => {
    const n = gen.current;
    const s = ref.current;
    if (s.phase !== "choose") return;
    const trial = TRIALS[s.trial]!;
    const [card, ...deck] = s.deck;
    if (!card) return;
    setDeadline(null);
    update({ phase: "busy", picked: guess, deck, pending: { card, faceUp: false, hidden: true }, timedOut, note: timedOut ? { text: "Time's up: picked at random", tone: "info" } : null });
    await sleep(30);
    // The deal starts (at the deck) before the card is shown, so it never flashes in its place first.
    const dealt =
      pendingEl.current && deckEl.current
        ? glide(pendingEl.current, deckEl.current.getBoundingClientRect(), "from", 420)
        : Promise.resolve();
    update({ pending: { card, faceUp: false } });
    await dealt;
    if (!alive(n)) return;
    update({ pending: { card, faceUp: true } });
    await sleep(lessMotion() ? 200 : 550);
    if (!alive(n)) return;
    const verdict = judge(trial, ref.current.run, card, guess);
    if (verdict === "right") {
      const run = [...ref.current.run, card];
      update({ run, pending: null, note: { text: "Right!", tone: "good" } });
      await sleep(800);
      if (!alive(n)) return;
      if (run.length === 4) return finish(n);
      update({ trial: run.length, phase: "choose", picked: null, note: null, timedOut: false });
      return;
    }
    if (verdict === "free") {
      update({
        note: {
          text: "Go again",
          tone: "free",
        },
      });
      await sleep(1400);
      if (!alive(n)) return;
      if (pendingEl.current && usedEl.current)
        await glide(pendingEl.current, usedEl.current.getBoundingClientRect(), "to", 420);
      if (!alive(n)) return;
      update((st) => ({ used: [...st.used, card], pending: null, phase: "choose", picked: null, note: null }));
      return;
    }
    // Wrong: the whole run goes to the used pile, and it's the other person's turn.
    update({ note: { text: s.turn === "you" ? "Missed" : `${PARTNER} missed`, tone: "bad" } });
    await sleep(1300);
    if (!alive(n)) return;
    await sweep(n);
    if (!alive(n)) return;
    const st = ref.current;
    if (st.rebuttal === st.turn) {
      // The rebuttal missed: whoever finished first wins.
      update({ phase: "over", outcome: other(st.turn), note: null });
      return;
    }
    await startTurn(other(st.turn), n);
  };

  const finish = async (n: number) => {
    const s = ref.current;
    const who = s.turn;
    if (s.rebuttal === who) {
      update({ phase: "over", outcome: "draw", note: null });
      return;
    }
    if (who === s.starter) {
      // The first player finished: the other gets one run to tie (equal turns).
      update({
        note: {
          text: who === "you" ? "Four in a row! Alex gets one run to tie" : "Alex got four in a row! One run to tie",
          tone: "good",
        },
      });
      await sleep(1900);
      if (!alive(n)) return;
      await sweep(n);
      if (!alive(n)) return;
      await startTurn(other(who), n, other(who));
      return;
    }
    update({ phase: "over", outcome: who, note: null });
  };

  const begin = (starter: Who, setup?: (s: Game) => Partial<Game>) => {
    const n = ++gen.current;
    setDeadline(null);
    setFan(null);
    ref.current = newGame(starter);
    if (setup) ref.current = { ...ref.current, ...setup(ref.current) };
    setG(ref.current);
    void (async () => {
      // A fresh game (not a jump into the middle of one): show the new deck, every card, then shuffle it.
      if (!setup) {
        update({ phase: "busy", opening: true, note: { text: "A fresh deck", tone: "info" } });
        setFan("in");
        await sleep(lessMotion() ? 900 : 1500);
        if (!alive(n)) return;
        setFan("flip");
        await sleep(lessMotion() ? 200 : 900);
        if (!alive(n)) return;
        setFan("gather");
        await sleep(lessMotion() ? 0 : 650);
        if (!alive(n)) return;
        update({ shuffling: true, note: { text: "Shuffling", tone: "info" } });
        setFan(null);
        if (!(await riffleAndSettle(n))) return;
        update({ shuffling: false, opening: false, note: null });
      }
      void startTurn(ref.current.turn, n, ref.current.rebuttal, true);
    })();
  };

  // Again: a fresh deck, the loser starts (a draw: random).
  const again = () => {
    const o = ref.current.outcome;
    begin(o === "you" ? "partner" : o === "partner" ? "you" : Math.random() < 0.5 ? "you" : "partner");
  };

  // The mockup's jumps (the panel's "Jump to").
  const jump = (to: string) => {
    const take = (deck: Card[], want: (c: Card) => boolean) => {
      const i = deck.findIndex(want);
      return [deck[i]!, ...deck.slice(0, i), ...deck.slice(i + 1)] as Card[];
    };
    const pull = (deck: Card[], c: Card) =>
      deck.filter((d) => !(d.rank === c.rank && d.suit === c.suit));
    if (to === "you-start") return begin("you");
    if (to === "partner-start") return begin("partner");
    if (to === "alex-turn") return begin("partner", () => ({}));
    if (to === "near-shuffle")
      return begin("you", (s) => ({ deck: s.deck.slice(0, 11), used: s.deck.slice(11) }));
    if (to === "shuffle-now")
      return begin("you", (s) => ({ deck: s.deck.slice(0, 9), used: s.deck.slice(9) }));
    if (to === "free-pass-inout")
      return begin("you", (s) => {
        const run: Card[] = [
          { rank: "5", suit: "hearts" },
          { rank: "J", suit: "clubs" },
        ];
        let deck = run.reduce(pull, s.deck);
        deck = take(deck, (c) => c.rank === "J");
        return { deck, run, trial: 2 };
      });
    if (to === "free-pass")
      return begin("you", (s) => {
        const first: Card = { rank: "7", suit: "hearts" };
        let deck = pull(s.deck, first);
        deck = take(deck, (c) => c.rank === "7");
        return { deck, run: [first], trial: 1 };
      });
    if (to === "your-rebuttal") return begin("you", () => ({ starter: "partner", rebuttal: "you" }));
    if (to === "one-to-go")
      return begin("you", (s) => {
        const run: Card[] = [
          { rank: "4", suit: "diamonds" },
          { rank: "J", suit: "spades" },
          { rank: "8", suit: "clubs" },
        ];
        return { deck: run.reduce(pull, s.deck), run, trial: 3 };
      });
    if (to === "won" || to === "draw") {
      const n = ++gen.current;
      void n;
      const run: Card[] = [
        { rank: "Q", suit: "hearts" },
        { rank: "6", suit: "clubs" },
        { rank: "9", suit: "diamonds" },
        { rank: "3", suit: "spades" },
      ];
      ref.current = { ...newGame("you"), run, trial: 4, phase: "over", outcome: to === "won" ? "you" : "draw" };
      setG(ref.current);
      return;
    }
    if (to === "timer-low") {
      begin("you");
      setTimeout(() => setDeadline(Date.now() + 5000), 1900);
    }
  };
  const jumpRef = useRef(jump);
  jumpRef.current = jump;
  useEffect(() => {
    const on = (e: Event) => jumpRef.current((e as CustomEvent<string>).detail);
    window.addEventListener(JUMP_EVENT, on);
    // (Read once per page load: dev's double effect would otherwise start a second game.)
    firstJump ??= sessionStorage.getItem("mockup:cs:jump") ?? "you-start";
    sessionStorage.removeItem("mockup:cs:jump");
    jumpRef.current(firstJump);
    return () => window.removeEventListener(JUMP_EVENT, on);
  }, []);

  // The pretend partner: thinks for a moment, shows their pick, then plays it.
  const playRef = useRef(play);
  playRef.current = play;
  useEffect(() => {
    if (g.phase !== "choose" || g.turn !== "partner") return;
    const n = gen.current;
    const trial = TRIALS[g.trial]!;
    const guess = partnerGuess(trial, g.run);
    const t1 = setTimeout(() => alive(n) && update({ picked: guess }), 1500);
    const t2 = setTimeout(() => {
      if (alive(n)) void playRef.current(guess);
    }, 2200);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [g.phase, g.turn, g.trial, g.run.length, g.deck.length]);

  // The 30 s timer: each choice starts it; at 0, a random pick.
  useEffect(() => {
    if (!timerOn || g.phase !== "choose") return setDeadline(null);
    setNow(Date.now());
    setDeadline((d) => d ?? Date.now() + TURN_SECONDS * 1000);
  }, [timerOn, g.phase, g.trial, g.turn, g.deck.length]);
  useEffect(() => {
    if (deadline === null) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [deadline]);
  const left = deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
  useEffect(() => {
    if (left !== 0 || g.phase !== "choose" || g.turn !== "you") return;
    const choices = CHOICES[TRIALS[g.trial]!];
    void playRef.current(choices[Math.floor(Math.random() * choices.length)]!, true);
  }, [left, g.phase, g.turn, g.trial]);

  const trial = TRIALS[g.trial]!;
  const yours = g.turn === "you";
  const felt = look === "felt";

  return (
    <div className="relative mx-auto flex min-h-dvh max-w-[90rem] flex-1 flex-col px-4 pt-3 pb-24 sm:px-8">
      <header className="glass-bar sticky top-3 z-40 -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-[28px] px-3 py-3 sm:-mx-5 sm:px-6 sm:py-3.5 lg:grid lg:grid-cols-[auto_1fr_auto]">
        <span className="pt-0.5 pb-1 font-hand text-[28px] leading-none font-bold sm:text-[34px]">Magnolia</span>
        <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
          <TurnBar g={g} tone={tone} />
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
      <main className="mt-6 grid w-full items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_minmax(0,1fr)]">
        <Camera who="you" active={yours && !g.outcome && !g.opening} />

        <section
          aria-label={name}
          className={`relative overflow-hidden p-5 sm:p-6 ${felt ? "rounded-[28px] text-white shadow-[0_0_0_2px_#0b4a2c,0_5px_0_#062e1b]" : panel}`}
          style={
            felt
              ? { background: "radial-gradient(120% 90% at 50% 30%, #1d7a4a 0%, #0f5a35 60%, #0b4a2c 100%)" }
              : undefined
          }
        >
          {/* The deck and the used pile (only its top card shows: remember the rest). */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col items-center gap-1.5">
              <div ref={deckEl} className="relative w-20 sm:w-24">
                <DeckStack look={look} count={g.deck.length} shuffling={g.shuffling || g.opening} />
                {showCount && (
                  <span
                    className={`absolute -right-2 -bottom-2 grid min-w-8 place-items-center rounded-full px-2 py-1 text-xs font-black shadow-[0_2px_0_var(--edge)] ${felt ? "bg-white text-[#0b4a2c]" : "bg-secondary"}`}
                  >
                    {g.shuffling || g.opening ? "…" : g.deck.length}
                  </span>
                )}
              </div>
              <span className={`text-xs font-bold ${felt ? "text-white/80" : "text-ink-soft"}`}>Deck</span>
            </div>

            <div className="flex min-w-0 flex-1 flex-col items-center justify-center self-center text-center">
              <span className={`text-xs font-bold tracking-wide uppercase ${felt ? "text-white/70" : "text-ink-soft"}`}>
                {name}
              </span>
              {valuesInMiddle && (
                <ValueRow felt={felt} wrap marks={trial === "higher-lower" || trial === "in-out" ? g.run : []} />
              )}
            </div>

            <div className="flex flex-col items-center gap-1.5">
              <div ref={usedEl} className="relative aspect-[5/7] w-20 sm:w-24">
                {g.used.length > 1 && (
                  <div className="absolute inset-0 translate-x-[3px] translate-y-[3px] rotate-3 rounded-[10%/7%] bg-white/70 shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.12)]" />
                )}
                {g.used.length ? (
                  <PlayingCard
                    key={`${g.used.length}`}
                    card={g.used[g.used.length - 1]!}
                    faceUp
                    look={look}
                    className="absolute inset-0 -rotate-2"
                  />
                ) : (
                  <div className={`size-full rounded-[10%/7%] border-2 border-dashed ${felt ? "border-white/35" : "border-edge"}`} />
                )}
              </div>
              <span className={`text-xs font-bold ${felt ? "text-white/80" : "text-ink-soft"}`}>Used</span>
            </div>
          </div>

          {/* The card values, in order: their own row, so they never squeeze between the deck and the pile. */}
          {!valuesInMiddle && (
            <div className="mt-3">
              <ValueRow felt={felt} marks={trial === "higher-lower" || trial === "in-out" ? g.run : []} />
            </div>
          )}

          {/* The run: four places, one per trial. */}
          <ol className={`${valuesInMiddle ? "mt-6" : "mt-3"} grid grid-cols-4 gap-3 sm:gap-4`}>
            {TRIALS.map((t, i) => {
              const kept = g.run[i];
              const here = i === g.trial && !g.outcome && !g.opening && g.run.length === i;
              return (
                <li key={t} className="flex flex-col items-center gap-2">
                  <div
                    className={`relative aspect-[5/7] w-full max-w-28 rounded-[10%/7%] transition-shadow ${
                      kept || (here && g.pending) ? "" : `border-2 border-dashed ${felt ? "border-white/35" : "border-edge"}`
                    } ${here && !g.pending ? (felt ? "shadow-[0_0_0_3px_#ffd43b]" : "shadow-[0_0_0_3px_var(--primary)]") : ""}`}
                  >
                    {kept && (
                      <PlayingCard
                        ref={(el) => {
                          runEls.current[i] = el;
                        }}
                        card={kept}
                        faceUp
                        look={look}
                        className="absolute inset-0"
                      />
                    )}
                    {here && g.pending && (
                      <PlayingCard
                        key={`${g.pending.card.rank}-${g.pending.card.suit}`}
                        ref={pendingEl}
                        card={g.pending.card}
                        faceUp={g.pending.faceUp}
                        look={look}
                        className={`absolute inset-0 z-10 ${g.note?.tone === "bad" ? "cs-shake" : ""}`}
                        style={{ visibility: g.pending.hidden ? "hidden" : "visible" }}
                      />
                    )}
                  </div>
                  <span
                    className={`text-center text-xs font-bold ${
                      i < g.run.length ? (felt ? "text-[#ffd43b]" : "text-foreground") : felt ? "text-white/70" : "text-ink-soft"
                    }`}
                  >
                    {slotLabels ? (
                      <SlotSymbols i={i} />
                    ) : (
                      ["Red or black", "Higher or lower", "In or out", "Suit"][i]
                    )}
                  </span>
                </li>
              );
            })}
          </ol>

          {/* What's happening, and the choices. */}
          <div
            key={`${g.turn}-${g.rebuttal ?? ""}-${g.outcome ?? ""}`}
            className="cs-fade mt-6 flex min-h-40 flex-col items-center gap-3"
          >
            {g.outcome ? (
              <Outcome outcome={g.outcome} felt={felt} onAgain={again} />
            ) : (
              <>
                <div className="flex h-11 items-center justify-center">
                {g.note ? (
                  <span
                    key={g.note.text}
                    aria-live="polite"
                    className={`cs-pop rounded-full px-5 py-1.5 text-lg font-black shadow-[0_3px_0_rgb(0_0_0/0.12)] ${
                      g.note.tone === "good"
                        ? "bg-[#d9f7e3] text-[#14653a]"
                        : g.note.tone === "bad"
                          ? "bg-pink-tint text-pink-ink"
                          : g.note.tone === "free"
                            ? "bg-primary text-primary-foreground"
                            : "bg-secondary text-foreground"
                    }`}
                  >
                    {g.note.text}
                  </span>
                ) : (
                <p className="text-center text-xl font-black" aria-live="polite">
                  {g.shuffling
                    ? "Shuffling…"
                    : yours
                      ? TRIAL_TITLE[trial]
                      : g.picked
                        ? ""
                        : `${PARTNER} is choosing…`}
                </p>
                )}
                </div>
                {!g.opening && <Choices
                  trial={trial}
                  picked={g.picked}
                  disabled={!yours || g.phase !== "choose" || g.opening}
                  watching={!yours}
                  felt={felt}
                  onPick={(x) => void play(x)}
                />}
                {timerOn && left !== null && deadline !== null && g.phase === "choose" && (
                  <TimerBar key={deadline} deadline={deadline} left={left} felt={felt} yours={yours} />
                )}
              </>
            )}
          </div>

          {fan && <Fan phase={fan} />}
          {/* Where the shuffle happens (measured even when empty). */}
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-24 flex justify-center">
            <div ref={spotEl} className="aspect-[5/7] w-28" />
          </div>
          {g.shuffling && (
            <div className="pointer-events-none absolute inset-x-0 top-24 z-30 flex justify-center">
              <div ref={riffleEl} className="relative aspect-[5/7] w-28">
                {Array.from({ length: 10 }, (_, i) => (
                  <div
                    key={i}
                    className={`absolute inset-0 ${i % 2 ? "cs-riffle-r" : "cs-riffle-l"}`}
                    style={{ animationDelay: `${i * 40}ms`, zIndex: i }}
                  >
                    <CardBack look={look} className="shadow-[0_2px_4px_rgb(0_0_0/0.25)]" />
                  </div>
                ))}
              </div>
            </div>
          )}
          {banner && (
            <div key={banner.key} className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
              <span
                className="cs-banner rounded-[22px] px-8 py-4 text-3xl font-black shadow-[0_6px_0_rgb(0_0_0/0.18)]"
                style={tone(banner.text.startsWith("Your") ? "you" : "partner").banner}
              >
                {banner.text}
              </span>
            </div>
          )}
        </section>

        <Camera who="partner" active={!yours && !g.outcome && !g.opening} />
      </main>
    </div>
  );
}

/** The new deck, face up in order, fanned across the table; every card turns over; then they gather in the middle. */
function Fan({ phase }: { phase: "in" | "flip" | "gather" }) {
  const cards = SUITS_ORDER.flatMap((suit) => RANKS.map((rank) => ({ rank, suit })));
  const gather = phase === "gather";
  return (
    <div className="pointer-events-none absolute inset-x-0 top-6 z-30 flex h-72 justify-center">
      <div className="relative h-full w-14">
        {cards.map((c, i) => {
          const angle = (i - 25.5) * 2.7;
          return (
            <div
              key={`${c.rank}-${c.suit}`}
              className="absolute bottom-0 left-0 w-14 transition-transform duration-500 ease-in-out"
              style={{
                transformOrigin: "50% 260%",
                // (Gathered: the same place and size as the shuffle's stack, so the riffle carries straight on.)
                transform: gather ? "translate(0px, 67px) scale(2)" : `rotate(${angle}deg)`,
                transitionDelay: `${gather ? (51 - i) * 3 : i * 10}ms`,
                animation: phase === "in" ? `cs-pop 0.3s ${i * 10}ms both` : undefined,
              }}
            >
              <PlayingCard card={c} faceUp={phase === "in"} look="magnolia" style={{ transitionDelay: `${i * 8}ms` }} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
const SUITS_ORDER = ["spades", "hearts", "clubs", "diamonds"] as const;

/** The slots' labels as symbols (the owner, round 4): the two (or four) choices, between bars. */
function SlotSymbols({ i }: { i: number }) {
  const bar = <span className="mx-1 text-ink-soft/60">|</span>;
  if (i === 0)
    return (
      <span className="text-sm">
        <span className="text-[#c8253a]">♥♦</span>
        {bar}
        <span>♣♠</span>
      </span>
    );
  if (i === 1)
    return (
      <span className="text-sm">
        ↑{bar}↓
      </span>
    );
  if (i === 2)
    return (
      <span className="text-sm">
        →←{bar}←→
      </span>
    );
  return (
    <span className="text-sm">
      <span className="text-[#c8253a]">♥</span>
      {bar}
      <span className="text-[#c8253a]">♦</span>
      {bar}♣{bar}♠
    </span>
  );
}

const PALETTES: Record<string, { colour: string }> = {
  blue: { colour: "#2f62d6" },
  pink: { colour: "#e8579c" },
  orange: { colour: "#f97316" },
  lime: { colour: "#a3e635" },
  violet: { colour: "#a78bfa" },
  green: { colour: "#16a34a" },
};
function useColours(): Record<Who, string> {
  const [mine, theirs] = useMockup("colours").split("-") as [string, string];
  return { you: PALETTES[mine]!.colour, partner: PALETTES[theirs]!.colour };
}

/** How a turn is coloured: each person's colour (their camera's), or yellow for you and pink for them. */
function useTone() {
  const colours = useColours();
  const person = true; // Locked in (round 4).
  return (who: Who) => {
    const c = person ? colours[who] : who === "you" ? "#ffd43b" : "#e8579c";
    return {
      colour: c,
      pill: { background: `color-mix(in oklch, ${c} 24%, var(--card))`, color: "var(--foreground)" },
      banner: {
        background: `color-mix(in oklch, ${c} 26%, var(--card))`,
        color: "var(--foreground)",
        boxShadow: `0 0 0 3px ${c}, 0 6px 0 rgb(0 0 0 / 0.18)`,
      },
    };
  };
}

/** The bar's middle: whose turn it is, and their streak: passed trials filled, the one they're on ringed. */
function TurnBar({ g, tone }: { g: Game; tone: ReturnType<typeof useTone> }) {
  if (g.opening) return <span className="rounded-full bg-secondary px-4 py-2 text-sm font-black">New game</span>;
  if (g.outcome)
    return (
      <span className="rounded-full bg-secondary px-4 py-2 text-sm font-black">
        {g.outcome === "draw" ? "Draw" : g.outcome === "you" ? "You win" : `${PARTNER} wins`}
      </span>
    );
  const t = tone(g.turn);
  return (
    <div className="flex items-center gap-3">
      <span className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-black transition-colors" style={t.pill}>
        <span className="size-2.5 rounded-full" style={{ background: t.colour }} />
        {g.turn === "you" ? "Your turn" : `${PARTNER}'s turn`}
        {g.rebuttal === g.turn && (
          <span className="rounded-full bg-card/80 px-2 py-0.5 text-xs text-foreground">Rebuttal</span>
        )}
      </span>
      <span className="flex items-center gap-1.5" aria-label={`Trial ${g.run.length + 1} of 4`}>
        {TRIALS.map((tr, i) => {
          const passed = i < g.run.length;
          const on = i === g.run.length;
          return (
            <span
              key={tr}
              className={`rounded-full transition-all ${on ? "size-3.5" : "size-3"} ${passed || on ? "" : "bg-secondary shadow-[inset_0_0_0_2px_var(--border)]"}`}
              style={
                passed
                  ? { background: t.colour }
                  : on
                    ? { background: "var(--card)", boxShadow: `inset 0 0 0 3px ${t.colour}` }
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
 * A camera, as in the room: a soft ring in the person's colour that turns full and pulses while they talk (when
 * their mic is on). Whose turn (the panel) has to read differently from talking:
 *   A gold: a gold ring outside their colour.   B own: their colour full and steady (looks like talking).
 *   D glow: a soft glow of their colour around the camera; talking still pulses the ring.
 *   E glow + tag: the glow; talking shows as moving bars on their name tag instead of the ring.
 *   F sweep: a light that runs around their ring.   G lift: the glow, and the camera lifts a little.
 */
function Camera({ who, active }: { who: Who; active: boolean }) {
  // Locked in (round 5): their camera lifts a little, and a light runs slowly round their colour ring; talking still
  // pulses the ring itself.
  const colour = useColours()[who];
  const talking = useMockup("talking") === (who === "you" ? "you" : "alex");
  const tagTalk = false;
  const halo = talking ? "talk-halo" : "halo";
  return (
    <div className={`relative transition-transform duration-500 ease-out ${active ? "-translate-y-1.5 scale-[1.03]" : ""}`}>
      {active && (
        <div aria-hidden className="absolute -inset-[11px] overflow-hidden rounded-[33px]">
          <div
            className="cs-sweep absolute top-1/2 left-1/2 aspect-square w-[160%]"
            style={{ background: `conic-gradient(from 0deg, transparent, ${colour} 10%, white 16%, ${colour} 22%, transparent 34%, transparent)` }}
          />
        </div>
      )}
      <figure
        className={`relative aspect-[3/4] rounded-[22px] bg-card ${halo}`}
        style={
          {
            "--person-color": colour,

          } as React.CSSProperties
        }
      >
        <div
          className="absolute inset-0 grid place-items-center overflow-hidden rounded-[20px]"
          style={{ background: `linear-gradient(160deg, color-mix(in oklch, ${colour} 30%, var(--muted)), var(--muted))` }}
        >
          <span className="text-6xl font-black text-foreground/25">{who === "you" ? "You" : PARTNER[0]}</span>
        </div>
        <figcaption className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--on-video)] px-3 py-1 text-sm font-bold text-[var(--on-video-foreground)]">
          {tagTalk && talking ? (
            <span className="flex h-3 items-end gap-[2px]" aria-label="talking">
              {[0, 1, 2].map((k) => (
                <span key={k} className="cs-bars w-[3px] rounded-full" style={{ background: colour, animationDelay: `${k * 120}ms` }} />
              ))}
            </span>
          ) : (
            <span className="size-2.5 rounded-full" style={{ background: colour }} />
          )}
          {nameOf(who)}
        </figcaption>
        <span className="absolute right-3 bottom-3 rounded-full bg-black/35 px-2 py-0.5 text-[10px] font-bold text-white">
          camera
        </span>
      </figure>
    </div>
  );
}

/** The deck: a stack whose thickness follows the cards left; the riffle while shuffling. */
function DeckStack({ look, count, shuffling }: { look: Look; count: number; shuffling: boolean }) {
  if (shuffling)
    return <div className="aspect-[5/7] w-full rounded-[10%/7%] border-2 border-dashed border-edge" />;
  const layers = Math.max(count ? 1 : 0, Math.ceil(count / 9));
  return (
    <div className="relative aspect-[5/7] w-full">
      {count === 0 && <div className="size-full rounded-[10%/7%] border-2 border-dashed border-edge" />}
      {Array.from({ length: layers }, (_, i) => (
        <div
          key={i}
          className="absolute inset-0"
          style={{ transform: `translate(${(layers - 1 - i) * 0.9}px, ${(layers - 1 - i) * 1.1}px)` }}
        >
          <CardBack look={look} className="shadow-[0_1px_2px_rgb(0_0_0/0.3)]" />
        </div>
      ))}
    </div>
  );
}

/** The cards' values in order (the owner: show the row, not "Ace is high"); the run's cards marked. */
function ValueRow({ felt, marks, wrap = false }: { felt: boolean; marks: readonly Card[]; wrap?: boolean }) {
  const marked = new Set(marks.map(value));
  return (
    <div className="mt-2 flex flex-col items-center gap-1">
      <div className={`flex justify-center gap-0.5 ${wrap ? "flex-wrap" : ""}`} aria-label="Card values, lowest to highest: 2 to Ace">
        {RANKS.map((r, i) => (
          <span
            key={r}
            className={`grid h-6 min-w-6 place-items-center rounded-md px-1 text-xs font-black transition-colors ${
              marked.has(i)
                ? "bg-primary text-primary-foreground"
                : felt
                  ? "bg-white/12 text-white/85"
                  : "bg-secondary text-ink-soft"
            }`}
          >
            {r}
          </span>
        ))}
      </div>
      <span className={`text-[10px] font-bold ${felt ? "text-white/60" : "text-ink-soft"}`}>lowest → highest</span>
    </div>
  );
}

const SUIT_TINT: Record<Suit, string> = {
  hearts: "text-[#c8253a]",
  diamonds: "text-[#c8253a]",
  clubs: "text-[#1f1b2e]",
  spades: "text-[#1f1b2e]",
};

function Choices({
  trial,
  picked,
  disabled,
  watching,
  felt,
  onPick,
}: {
  trial: Trial;
  picked: Guess | null;
  disabled: boolean;
  watching: boolean;
  felt: boolean;
  onPick: (g: Guess) => void;
}) {
  const icon = (c: Guess): ReactNode => {
    if (c === "red") return <span className="text-[#c8253a]">♥♦</span>;
    if (c === "black") return <span className={felt ? "text-[#1f1b2e]" : "text-foreground"}>♣♠</span>;
    if (c === "higher") return "↑";
    if (c === "lower") return "↓";
    if (c === "between") return "→←";
    if (c === "outside") return "←→";
    const red = c === "hearts" || c === "diamonds";
    return (
      <span className={`text-2xl ${red ? SUIT_TINT[c as Suit] : felt ? "text-[#1f1b2e]" : "text-foreground"}`}>
        {SUIT_SYMBOL[c as Suit]}
      </span>
    );
  };
  return (
    <div className={`grid w-full max-w-md gap-3 ${CHOICES[trial].length === 4 ? "grid-cols-4" : "grid-cols-2"}`}>
      {CHOICES[trial].map((c) => {
        const on = picked === c;
        const ring = true; // Locked in (round 5): a pick shows as the gold ring.
        return (
          <button
            key={c}
            type="button"
            disabled={disabled && !on}
            aria-pressed={on}
            onClick={() => onPick(c)}
            style={on && ring ? { boxShadow: "0 0 0 4px #ffd43b, 0 0 18px rgb(255 212 59 / 0.6), 0 4px 0 var(--edge)" } : undefined}
            className={`press shrink flex flex-col items-center gap-1 rounded-[20px] px-3 py-3 text-base font-extrabold ${
              on && !ring
                ? "bg-primary text-primary-foreground shadow-[0_0_0_3px_var(--primary-edge)]"
                : on && ring
                  ? "bg-card"
                  : felt
                  ? "bg-white text-[#1f1b2e]"
                  : "bg-card shadow-[0_0_0_2px_var(--border),0_4px_0_var(--edge)]"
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

function TimerBar({
  deadline,
  left,
  felt,
  yours,
}: {
  deadline: number;
  left: number;
  felt: boolean;
  yours: boolean;
}) {
  // How far in it already is (a jump can start it at 5 s): the drain starts that far along.
  const [done] = useState(() => Math.max(0, TURN_SECONDS - (deadline - Date.now()) / 1000));
  return (
    <div className="flex w-full max-w-md items-center gap-2" aria-label={`${left} seconds left`}>
      <Timer aria-hidden className={`size-4 ${felt ? "text-white/80" : "text-ink-soft"}`} />
      <div className={`h-2 flex-1 overflow-hidden rounded-full ${felt ? "bg-white/20" : "bg-secondary"}`}>
        <div
          className={`cs-drain h-full origin-left rounded-full transition-colors duration-500 ${left <= 5 ? "bg-[#e5484d]" : "bg-primary"}`}
          style={{ animationDuration: `${TURN_SECONDS}s`, animationDelay: `-${done}s` }}
        />
      </div>
      <span className={`w-8 text-right text-sm font-black tabular-nums ${left <= 5 ? "text-[#e5484d]" : ""}`}>{left}s</span>
    </div>
  );
}

function Outcome({ outcome, felt, onAgain }: { outcome: Who | "draw"; felt: boolean; onAgain: () => void }) {
  const pressedAgain = "yellow"; // Locked in (round 6): the action keeps its yellow, "Not yet".
  const [mine, setMine] = useState<"lobby" | "again" | null>(null);
  const [theirs, setTheirs] = useState<"lobby" | "again" | null>(null);
  // The pretend partner presses the same a moment after you; both on Again starts the next game.
  useEffect(() => {
    if (!mine) return;
    const id = setTimeout(() => setTheirs(mine), 1600);
    return () => clearTimeout(id);
  }, [mine]);
  useEffect(() => {
    if (mine === "again" && theirs === "again") onAgain();
  }, [mine, theirs, onAgain]);
  const press = (c: "lobby" | "again") => {
    setTheirs(null);
    setMine((m) => (m === c ? null : c));
  };
  return (
    <div className="cs-pop flex flex-col items-center gap-3 text-center">
      {/* (Compact, so "How was your date?" fits on a 1200 x 800 screen too.) */}
      <h2 className="flex items-center gap-2 text-3xl font-black">
        <Trophy aria-hidden className={`size-8 ${felt ? "text-[#ffd43b]" : "text-primary-edge"}`} />
        {outcome === "draw" ? "Draw!" : outcome === "you" ? "You win!" : `${PARTNER} wins!`}
      </h2>
      <div className="grid w-72 grid-cols-2 gap-2">
        {(["lobby", "again"] as const).map((c) => {
          const pressed = mine === c;
          const yellow = c === "again" && (!pressed || pressedAgain === "yellow");
          return (
            <button
              key={c}
              type="button"
              aria-pressed={pressed}
              onClick={() => press(c)}
              className={`${yellow ? button.primary : button.secondary} h-11 w-full min-w-0 justify-center px-3`}
            >
              {pressed ? "Not yet" : c === "lobby" ? "Lobby" : "Again"}
            </button>
          );
        })}
      </div>
      <p className={`-my-1 min-h-5 text-sm ${felt ? "text-white/70" : "text-ink-soft"}`}>
        {mine && theirs === "lobby" && mine === "lobby"
          ? "Off to the lobby (the mockup stops here)"
          : mine
            ? `Waiting for ${PARTNER}`
            : ""}
      </p>
      <div className="w-full [&>div]:mt-0 [&>div]:pt-3">
        <DateFeedback booth={null} />
      </div>
    </div>
  );
}
