import { describe, expect, it } from "vitest";
import {
  fullDeck,
  newSuitGame,
  shuffleDeck,
  suitContinue,
  suitDueAt,
  suitFor,
  suitPause,
  suitPick,
  suitResume,
  suitStarter,
  suitTimeOut,
  SuitStateSchema,
  type SuitState,
} from "./suitYourself";

/**
 * #59 Suit Yourself, the shared rules (written from docs/specs/59-suit-yourself.md before the code). Numbers are
 * the spec's own (52 cards, fewer than 10, 30 s, 1 s, 5.5 / 3 / 1.8 / 2.4 / 3.4 s, 2 time-outs), never the code's.
 *
 * Cards are written value + suit letter: "2h" … "10s" … "Ac" (hearts, diamonds, clubs, spades).
 */

const VALUES = ["2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K", "A"];
const SUITS = ["h", "d", "c", "s"];
const ALL = SUITS.flatMap((s) => VALUES.map((v) => v + s));

/** A random whole number in [0, n), from a seeded generator (so the tests repeat). */
function seeded(seed = 1) {
  let x = seed;
  return (n: number) => {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    return x % n;
  };
}
const first = () => 0;

/** A game started by `starter` at time 0, whose next cards are `next` (then the rest of a deck). */
function game(starter: "host" | "guest" = "host", next: string[] = []): SuitState {
  const g = newSuitGame({ starter, game: 1, now: 0, randomInt: seeded() });
  const rest = g.deck.filter((c) => !next.includes(c));
  const deck = [...next, ...rest];
  return { ...g, deck, left: deck.length };
}
/** The moment a pick is open (its 30 s has started). */
const open = (g: SuitState) => g.timer!.startsAt;
/** Picks for whoever's turn it is, at the moment it opens. */
function pick(g: SuitState, guess: string, at = open(g)): SuitState {
  const next = suitPick(g, g.turn, g.picks, guess as never, at, first);
  if (!next) throw new Error(`pick ${guess} refused`);
  return next;
}

describe("P1: one real deck", () => {
  it("has 52 different cards, 2 lowest to Ace highest, no jokers", () => {
    const d = fullDeck();
    expect(d).toHaveLength(52);
    expect(new Set(d).size).toBe(52);
    expect([...d].sort()).toEqual([...ALL].sort());
  });

  it("a shuffle is the same 52 cards in a new order", () => {
    const d = shuffleDeck(fullDeck(), seeded(7));
    expect([...d].sort()).toEqual([...ALL].sort());
    expect(d).not.toEqual(fullDeck());
  });

  it("is unbiased: over many shuffles each card is first about 1 time in 52", () => {
    const rng = (n: number) => Math.floor(Math.random() * n);
    const firsts = new Map<string, number>();
    const N = 26_000;
    for (let i = 0; i < N; i++) {
      const c = shuffleDeck(fullDeck(), rng)[0]!;
      firsts.set(c, (firsts.get(c) ?? 0) + 1);
    }
    expect(firsts.size).toBe(52);
    for (const n of firsts.values()) {
      // Expected 500 each; a fair shuffle stays well within ±30% (a biased one, e.g. sort by random, doesn't).
      expect(n).toBeGreaterThan(350);
      expect(n).toBeLessThan(650);
    }
  });

  it("a new game starts with a fresh, shuffled, full deck", () => {
    const g = newSuitGame({ starter: "host", game: 1, now: 0, randomInt: seeded(3) });
    expect(g.left).toBe(52);
    expect([...g.deck].sort()).toEqual([...ALL].sort());
    expect(g.run).toEqual([]);
    expect(g.usedTop).toBeNull();
    expect(SuitStateSchema.safeParse(g).success).toBe(true);
  });

  it("attack: what a browser is told never includes the deck's order, only how many are left", () => {
    const g = game();
    const told = suitFor(g);
    expect(told.deck).toEqual([]);
    expect(told.left).toBe(52);
    // Not one undrawn card anywhere in it.
    const text = JSON.stringify(told);
    for (const c of g.deck) expect(text).not.toMatch(new RegExp(`"${c}"`));
  });

  it("every card drawn is used up: no card twice between shuffles", () => {
    let g = game();
    const seen: string[] = [];
    // Play many picks (misses and all) without a shuffle: the cards drawn are all different.
    for (let i = 0; i < 40 && g.shuffles === 0 && !g.outcome; i++) {
      g = pick(g, ["red", "higher", "between", "hearts"][g.run.length]!);
      seen.push(g.last!.card);
    }
    const before = seen.slice(0, seen.length);
    expect(new Set(before).size).toBe(before.length);
  });
});

describe("P2: a run of four trials, in order", () => {
  it("trial 1, red or black: hearts and diamonds are red", () => {
    expect(pick(game("host", ["5h"]), "red").last!.verdict).toBe("right");
    expect(pick(game("host", ["5d"]), "red").last!.verdict).toBe("right");
    expect(pick(game("host", ["5c"]), "red").last!.verdict).toBe("wrong");
    expect(pick(game("host", ["5s"]), "black").last!.verdict).toBe("right");
  });

  it("right: the card is kept in its place and it's the next trial", () => {
    const g = pick(game("host", ["5h"]), "red");
    expect(g.run).toEqual(["5h"]);
    expect(g.turn).toBe("host");
    expect(g.left).toBe(51);
  });

  it("trial 2, higher or lower than card 1 (Ace is high)", () => {
    const g = pick(game("host", ["5h", "9c", "3c"]), "red");
    expect(pick(g, "higher").last!.verdict).toBe("right");
    expect(pick(g, "lower").last!.verdict).toBe("wrong");
    const ace = pick(game("host", ["Kh", "Ac"]), "red");
    expect(pick(ace, "higher").last!.verdict).toBe("right");
    const two = pick(game("host", ["Ah", "2c"]), "red");
    expect(pick(two, "lower").last!.verdict).toBe("right");
  });

  it("trial 3, strictly in between or strictly outside cards 1 and 2", () => {
    const two = (n: string) => pick(pick(game("host", ["2h", "10c", n]), "red"), "higher");
    expect(pick(two("4s"), "between").last!.verdict).toBe("right");
    expect(pick(two("4s"), "outside").last!.verdict).toBe("wrong");
    expect(pick(two("Ks"), "outside").last!.verdict).toBe("right");
    expect(pick(two("Ks"), "between").last!.verdict).toBe("wrong");
    // (Card 2 lower than card 1 works the same way.)
    const low = pick(pick(game("host", ["Jh", "3c", "7s"]), "red"), "lower");
    expect(pick(low, "between").last!.verdict).toBe("right");
  });

  it("trial 4, the suit", () => {
    const three = (n: string) =>
      pick(pick(pick(game("host", ["2h", "10c", "5s", n]), "red"), "higher"), "between");
    expect(pick(three("9d"), "diamonds").last!.verdict).toBe("right");
    expect(pick(three("9d"), "hearts").last!.verdict).toBe("wrong");
  });

  it("wrong: the run goes to the used pile and it's your partner's turn, same deck", () => {
    const g = pick(pick(game("host", ["5h", "3c"]), "red"), "higher");
    expect(g.last!.verdict).toBe("wrong");
    expect(g.run).toEqual([]);
    expect(g.turn).toBe("guest");
    expect(g.usedTop).toBe("3c");
    expect(g.usedCount).toBe(2);
    expect(g.left).toBe(50);
  });

  it("attack: only the person whose turn it is can pick", () => {
    const g = game("host");
    expect(suitPick(g, "guest", g.picks, "red", open(g), first)).toBeNull();
  });

  it("attack: only one of this trial's choices", () => {
    const g = game("host");
    expect(suitPick(g, "host", g.picks, "higher", open(g), first)).toBeNull();
    expect(suitPick(g, "host", g.picks, "hearts", open(g), first)).toBeNull();
    const g2 = pick(game("host", ["5h"]), "red");
    expect(suitPick(g2, "host", g2.picks, "red", open(g2), first)).toBeNull();
    expect(suitPick(g2, "host", g2.picks, "between", open(g2), first)).toBeNull();
  });

  it("attack: once per card (a pick names how many came before it)", () => {
    const g = game("host", ["5h"]);
    const after = suitPick(g, "host", 0, "red", open(g), first)!;
    expect(after.picks).toBe(1);
    // The same pick again (a double click, a second tab) is refused.
    expect(suitPick(after, "host", 0, "higher", open(after), first)).toBeNull();
    expect(suitPick(after, "host", 5, "higher", open(after), first)).toBeNull();
  });

  it("no picks once the game is over", () => {
    let g = game("guest", ["5h", "9c", "7s", "2d"]);
    // The guest started; give them a finished run, then the host's rebuttal misses: over.
    g = pick(pick(pick(pick(g, "red"), "higher"), "between"), "diamonds");
    g = { ...g, deck: ["4c", ...g.deck.filter((c) => c !== "4c")] };
    g = pick(g, "red");
    expect(g.outcome).toBe("guest");
    expect(g.timer).toBeNull();
    expect(suitPick(g, g.turn, g.picks, "red", 10 ** 9, first)).toBeNull();
  });
});

describe("P3: free passes", () => {
  it("trial 2: a card equal to card 1 is a free pass: used up, same trial again", () => {
    const g = pick(pick(game("host", ["7h", "7c", "9d"]), "red"), "higher");
    expect(g.last!.verdict).toBe("free");
    expect(g.run).toEqual(["7h"]);
    expect(g.turn).toBe("host");
    expect(g.usedTop).toBe("7c");
    expect(g.left).toBe(50);
    // …and the next card answers the same trial.
    expect(pick(g, "higher").last!.verdict).toBe("right");
  });

  it("trial 3: a card equal to either edge is a free pass", () => {
    const two = (n: string) => pick(pick(game("host", ["5h", "Jc", n]), "red"), "higher");
    expect(pick(two("5s"), "between").last!.verdict).toBe("free");
    expect(pick(two("Js"), "outside").last!.verdict).toBe("free");
    expect(pick(two("Js"), "outside").run).toEqual(["5h", "Jc"]);
  });

  it("the two edges of trial 3 can never be equal (an equal card 2 was a free pass)", () => {
    let g = pick(game("host", ["7h", "7c", "7d", "7s", "8c"]), "red");
    g = pick(g, "higher"); // 7c: free
    g = pick(g, "higher"); // 7d: free
    g = pick(g, "higher"); // 7s: free
    g = pick(g, "higher"); // 8c: right
    expect(g.run).toEqual(["7h", "8c"]);
  });
});

describe("P4: shuffling only when it must", () => {
  /** A host turn ending in a miss, with `left` cards in the deck before it. */
  function missWith(left: number) {
    const g0 = game("host", ["5c"]);
    const g = { ...g0, deck: g0.deck.slice(0, left), left };
    return pick(g, "red"); // 5c is black: a miss, the guest's turn starts
  }

  it("10 or more left when a turn starts: no shuffle", () => {
    const g = missWith(11); // 10 left for the guest's turn
    expect(g.left).toBe(10);
    expect(g.shuffles).toBe(0);
  });

  it("9 left when a turn starts: all 52 back together, shuffled", () => {
    const g = missWith(10); // 9 left for the guest's turn
    expect(g.shuffles).toBe(1);
    expect(g.left).toBe(52);
    expect([...g.deck].sort()).toEqual([...ALL].sort());
    expect(g.usedTop).toBeNull();
    expect(g.usedCount).toBe(0);
  });

  it("never during a run, however few are left", () => {
    const g0 = game("host", ["5h", "9c", "7s"]);
    let g = { ...g0, deck: g0.deck.slice(0, 10), left: 10 };
    g = pick(pick(g, "red"), "higher");
    expect(g.left).toBe(8);
    expect(g.shuffles).toBe(0);
    expect(g.run).toHaveLength(2);
  });
});

describe("P5: who starts", () => {
  it("the given starter has the first turn", () => {
    expect(newSuitGame({ starter: "guest", game: 1, now: 0, randomInt: first }).turn).toBe("guest");
  });
  it("Again: whoever lost starts; after a draw, random", () => {
    expect(suitStarter("host", first)).toBe("guest");
    expect(suitStarter("guest", first)).toBe("host");
    const draws = new Set([0, 1].map((n) => suitStarter("draw", () => n)));
    expect(draws).toEqual(new Set(["host", "guest"]));
  });
});

describe("P6: winning, with equal turns", () => {
  const four = (g: SuitState) => pick(pick(pick(pick(g, "red"), "higher"), "between"), "diamonds");
  const STREAK = ["5h", "9c", "7s", "2d"];

  it("the starter finishes: the other gets one rebuttal run (not over yet)", () => {
    const g = four(game("host", STREAK));
    expect(g.outcome).toBeNull();
    expect(g.rebuttal).toBe("guest");
    expect(g.turn).toBe("guest");
    expect(g.run).toEqual([]);
  });

  it("the rebuttal finishes too: a draw", () => {
    let g = four(game("host", STREAK));
    g = {
      ...g,
      deck: [
        "6h",
        "Qc",
        "8s",
        "3d",
        ...g.deck.filter((c) => !["6h", "Qc", "8s", "3d"].includes(c)),
      ],
    };
    g = four(g);
    expect(g.outcome).toBe("draw");
  });

  it("the rebuttal misses: the starter wins", () => {
    let g = four(game("host", STREAK));
    g = { ...g, deck: ["4c", ...g.deck.filter((c) => c !== "4c")] };
    g = pick(g, "red");
    expect(g.outcome).toBe("host");
  });

  it("whoever went second finishes (not a rebuttal): they win at once", () => {
    let g = game("host", ["4c"]);
    g = pick(g, "red"); // the host misses
    expect(g.turn).toBe("guest");
    g = { ...g, deck: [...STREAK, ...g.deck.filter((c) => !STREAK.includes(c))] };
    g = four(g);
    expect(g.outcome).toBe("guest");
  });
});

describe("P7: 30 seconds a pick", () => {
  it("a new game's first 30 s start after the opening (5.5 s)", () => {
    const g = newSuitGame({ starter: "host", game: 1, now: 1000, randomInt: first });
    expect(g.timer!.startsAt).toBe(1000 + 5500);
    expect(suitDueAt(g)).toBe(1000 + 5500 + 30_000 + 1000);
  });

  it("a pick up to 1 s before the 30 s start counts; earlier is refused", () => {
    const g = game("host", ["5h"]);
    expect(suitPick(g, "host", 0, "red", open(g) - 1000, first)).not.toBeNull();
    expect(suitPick(g, "host", 0, "red", open(g) - 1001, first)).toBeNull();
  });

  it("a pick up to 1 s after time's up still counts; later is refused", () => {
    const g = game("host", ["5h"]);
    expect(suitPick(g, "host", 0, "red", open(g) + 31_000, first)).not.toBeNull();
    expect(suitPick(g, "host", 0, "red", open(g) + 31_001, first)).toBeNull();
  });

  it("the next 30 s start after what just happened is shown: right 1.8 s, free 2.4 s, miss 3.4 s", () => {
    const at = (g: SuitState) => open(g);
    const right = pick(game("host", ["5h"]), "red", 10_000);
    expect(right.timer!.startsAt).toBe(10_000 + 1800);
    const free = pick(pick(game("host", ["7h", "7c"]), "red"), "higher");
    expect(free.timer!.startsAt).toBe(at(pick(game("host", ["7h"]), "red")) + 2400);
    const miss = pick(game("host", ["5c"]), "red", 10_000);
    expect(miss.timer!.startsAt).toBe(10_000 + 3400);
  });

  it("a miss that needs a reshuffle: the miss, then the reshuffle (3 s)", () => {
    const g0 = game("host", ["5c"]);
    const g = pick({ ...g0, deck: g0.deck.slice(0, 10), left: 10 }, "red", 10_000);
    expect(g.shuffles).toBe(1);
    expect(g.timer!.startsAt).toBe(10_000 + 3400 + 3000);
  });

  it("time's up: the room picks one of that trial's choices at random", () => {
    const g = game("host", ["5h"]);
    const due = suitDueAt(g)!;
    expect(suitTimeOut(g, due - 1, first)).toBe(g); // not yet
    const after = suitTimeOut(g, due, first);
    expect(after.picks).toBe(1);
    expect(after.last!.timedOut).toBe(true);
    expect(["red", "black"]).toContain(after.last!.guess);
    // A different random number can pick the other choice.
    expect(suitTimeOut(g, due, () => 1).last!.guess).not.toBe(after.last!.guess);
  });

  it("nobody there: 2 time-outs in a row by the same person pause the game", () => {
    let g = game("host", ["5h", "9c"]);
    g = suitTimeOut(g, suitDueAt(g)!, first); // red, 5h: right
    expect(g.paused).toBe(false);
    g = suitTimeOut(g, suitDueAt(g)!, first); // the host's second in a row
    expect(g.paused).toBe(true);
    expect(g.timer).toBeNull();
    expect(suitDueAt(g)).toBeNull();
    // Paused: nothing is picked for anyone, however long.
    expect(suitTimeOut(g, 10 ** 12, first)).toBe(g);
  });

  it("a real pick in between starts the count again", () => {
    let g = game("host", ["5h", "9c", "7s"]);
    g = suitTimeOut(g, suitDueAt(g)!, first); // timed out (right)
    g = pick(g, "higher"); // a real pick
    g = suitTimeOut(g, suitDueAt(g)!, first); // timed out again, but not twice in a row
    expect(g.paused).toBe(false);
  });

  it("Continue (either of you) carries on, with a fresh 30 s", () => {
    let g = game("host", ["5h", "9c"]);
    g = suitTimeOut(g, suitDueAt(g)!, first);
    g = suitTimeOut(g, suitDueAt(g)!, first);
    const on = suitContinue(g, 500_000);
    expect(on.paused).toBe(false);
    expect(on.timer!.startsAt).toBe(500_000);
    expect(on.timeouts).toEqual({ host: 0, guest: 0 });
    // Not paused: Continue changes nothing.
    expect(suitContinue(on, 600_000)).toBe(on);
  });
});

describe("P8: partner away", () => {
  it("the clock stands still while away and carries on where it stood", () => {
    const g = game("host", ["5h"]);
    const t = open(g);
    const away = suitPause(g, t + 10_000);
    expect(suitDueAt(away)).toBeNull();
    // No picks while it stands still.
    expect(suitPick(away, "host", 0, "red", t + 11_000, first)).toBeNull();
    // Back 60 s later: still 20 s left.
    const back = suitResume(away, t + 70_000);
    expect(back.timer!.pausedAt).toBeNull();
    expect(suitDueAt(back)).toBe(t + 70_000 + 20_000 + 1000);
  });

  it("pausing twice keeps the first moment; resuming when not paused changes nothing", () => {
    const g = game("host");
    const a = suitPause(g, open(g) + 1000);
    expect(suitPause(a, open(g) + 5000)).toBe(a);
    expect(suitResume(g, 99)).toBe(g);
  });
});

describe("#59 review (independent review, part 1)", () => {
  it("M2: after a time-out, the next 30 s start once its card is shown, from when the room picked", () => {
    const g = game("host", ["5h"]);
    const due = suitDueAt(g)!;
    // The alarm went off 5 s late: the next pick still gets its full time after the card (right: 1.8 s).
    const after = suitTimeOut(g, due + 5000, first);
    expect(after.timer!.startsAt).toBe(due + 5000 + 1800);
    expect(suitDueAt(after)!).toBeGreaterThan(due + 5000);
  });

  it("M1: Continue while your partner's away: the clock waits for them (it stands still until they're back)", () => {
    let g = game("host", ["5h", "9c"]);
    g = suitTimeOut(g, suitDueAt(g)!, first);
    g = suitTimeOut(g, suitDueAt(g)!, first);
    expect(g.paused).toBe(true);
    const on = suitContinue(g, 500_000, true);
    expect(on.paused).toBe(false);
    expect(on.timer).toEqual({ startsAt: 500_000, pausedAt: 500_000 });
    expect(suitDueAt(on)).toBeNull();
    // Back 60 s later: the whole 30 s from then.
    const back = suitResume(on, 560_000);
    expect(back.timer).toEqual({ startsAt: 560_000, pausedAt: null });
  });

  it("time-outs that take turns: the same person's second in a row pauses it (the third time-out overall)", () => {
    // Each time-out picks red: 5c (the host misses), 6s (the guest misses), 7c (the host again).
    let g = game("host", ["5c", "6s", "7c"]);
    g = suitTimeOut(g, suitDueAt(g)!, first);
    expect(g.turn).toBe("guest");
    g = suitTimeOut(g, suitDueAt(g)!, first);
    expect(g.turn).toBe("host");
    expect(g.paused).toBe(false);
    g = suitTimeOut(g, suitDueAt(g)!, first);
    expect(g.paused).toBe(true);
  });
});
