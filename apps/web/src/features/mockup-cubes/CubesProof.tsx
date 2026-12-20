"use client";

// MOCKUP (exp/cube-count-mockups), round 7: proof of the fix for piles that fool you (the owner found Easy round 3,
// "it should be 7 blocks but it says 6", and Easy round 9's "floating" blocks). Every check here is the real one the
// piles are made with.
import { useState, type ReactNode } from "react";
import { ThemeToggle } from "@/features/theme/theme";
import { CubePile, STYLE } from "./draw";
import { usePaint, useWindowPaint } from "./panel";
import {
  ambiguous,
  apart,
  falseWall,
  LEVELS,
  looksRight,
  makePile,
  picture,
  type Pile,
} from "./piles";

const pileOf = (heights: number[][]): Pile => ({
  heights,
  balls: [],
  count: heights.flat().reduce((a, b) => a + b, 0),
  at: [0, 0],
});
const OLD_R3 = [
  [2, 0, 1],
  [0, 0, 1],
  [0, 1, 1],
];
/** The same picture, read as a stack of 3 on the cube in front of where the 2 really stood. */
const ALT_R3 = [
  [0, 0, 1],
  [0, 3, 1],
  [0, 1, 1],
];
const OLD_R9 = [
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 1, 0],
  [0, 1, 1, 1],
];
const OLD_N3 = [
  [2, 2, 0],
  [2, 0, 0],
  [1, 0, 1],
];
const OLD_N8 = [
  [0, 1, 0, 1],
  [0, 2, 0, 1],
  [3, 2, 0, 0],
  [1, 1, 0, 1],
];
const samePicture = (a: number[][], b: number[][]) => {
  const top = Math.max(...a.flat(), ...b.flat()) + 4;
  return picture(a, top, a.length + 4) === picture(b, top, b.length + 4);
};

function Tile({
  title,
  heights,
  children,
}: {
  title: string;
  heights: number[][];
  children: ReactNode;
}) {
  const win = useWindowPaint();
  const p = pileOf(heights);
  return (
    <figure className="flex flex-col gap-2 rounded-[22px] bg-card p-3 shadow-[0_0_0_2px_var(--border)]">
      <figcaption className="text-sm font-bold">{title}</figcaption>
      <div className={`${win} aspect-[4/3] rounded-[16px] p-3`}>
        <CubePile pile={p} still height={3} />
      </div>
      <div className="text-xs text-ink-soft">{children}</div>
    </figure>
  );
}

const Check = ({ ok, children }: { ok: boolean; children: ReactNode }) => (
  <span className={`font-bold ${ok ? "text-green-700 dark:text-green-400" : "text-pink-ink"}`}>
    {ok ? "✓" : "✗"} {children}
  </span>
);

export function CubesProof() {
  const paint = usePaint();
  const [sweep, setSweep] = useState<string | null>(null);
  const r3 = makePile(4242 + 2, LEVELS.easy[2]!);
  const r9 = makePile(4242 + 8, LEVELS.easy[8]!);
  const n3 = makePile(4242 + 2, LEVELS.normal[2]!);
  const n8 = makePile(4242 + 7, LEVELS.normal[7]!);
  const run = () => {
    let piles = 0;
    let fooled = 0;
    for (const lv of ["easy", "normal", "hard"] as const)
      for (let g = 1; g <= 20; g++)
        LEVELS[lv].forEach((r, i) => {
          piles++;
          if (!looksRight(makePile(g * 977 + i, r).heights)) fooled++;
        });
    setSweep(
      `${piles} new piles made just now (20 games of each level): ${fooled} could fool you.`,
    );
  };
  return (
    <div className={`${paint} mx-auto flex max-w-5xl flex-col gap-6 px-5 py-8`}>
      <style>{STYLE}</style>
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-black">The fix: piles that fooled you</h1>
        <ThemeToggle />
      </div>
      <p className="max-w-3xl text-sm text-ink-soft">
        In this view a cube one step further back looks exactly like a cube one level higher. So
        some piles could be read two ways, and the game only knew one of them. Now every pile is
        checked against both ways it could fool you, and only used if it can&apos;t.
      </p>

      <h2 className="text-xl font-extrabold">1. Easy round 3: two piles, one picture</h2>
      <div className="grid grid-cols-2 gap-4">
        <Tile title="What the game had: 6 cubes" heights={OLD_R3}>
          A stack of 2 standing on the floor at the back. Its foot is hidden behind the front cubes.
        </Tile>
        <Tile title="What you saw: 7 cubes" heights={ALT_R3}>
          A stack of 3 on the spot in front of it, one cube hidden under it. A different pile, the
          same picture.
        </Tile>
      </div>
      <p className="flex flex-col gap-1 text-sm">
        <span className="font-bold">
          Same picture, checked face by face: {samePicture(OLD_R3, ALT_R3) ? "yes" : "no"}, but 6
          and 7 cubes.
        </span>
        <Check ok={ambiguous(OLD_R3)}>The new rule catches it, and the pile is never used</Check>
      </p>

      <h2 className="text-xl font-extrabold">2. Easy round 9: a false wall</h2>
      <div className="grid grid-cols-2 gap-4">
        <Tile title="What the game had: 14 cubes, one layer" heights={OLD_R9}>
          The gap on the left corner lines one cube&apos;s side up right above the next cube&apos;s
          side, so two cubes on the floor look like a stack of 2, and the back row looks a level up,
          floating.
        </Tile>
        <div className="flex flex-col justify-center gap-1 text-sm">
          <Check ok={falseWall(OLD_R9)}>
            The new rule finds the false wall, and the pile is never used
          </Check>
          <span className="text-ink-soft">
            Gaps on the right and front edges of a block do the same, so a pattern&apos;s gaps
            can&apos;t go there.
          </span>
        </div>
      </div>

      <h2 className="text-xl font-extrabold">
        3. Normal rounds 3 and 8: a gap that doesn&apos;t look like one
      </h2>
      <div className="grid grid-cols-2 gap-4">
        <Tile title="Normal round 3, as it was" heights={OLD_N3}>
          The single cube at the front is on its own, but its corner touches the cubes behind it in
          the picture, so it all reads as one piece, lifted.
        </Tile>
        <Tile title="Normal round 8, as it was" heights={OLD_N8}>
          The same: separate clumps touching corners, so part of it looks raised.
        </Tile>
      </div>
      <p className="flex flex-col gap-1 text-sm">
        <Check ok={!apart(OLD_N3) && !apart(OLD_N8)}>
          The new rule catches both: separate clumps must never touch in the picture
        </Check>
      </p>

      <h2 className="text-xl font-extrabold">4. The same game now</h2>
      <div className="grid grid-cols-2 gap-4">
        <Tile title={`Easy round 3: ${r3.count} cubes`} heights={r3.heights}>
          <Check ok={looksRight(r3.heights)}>Can&apos;t be read another way</Check>
        </Tile>
        <Tile title={`Easy round 9: ${r9.count} cubes`} heights={r9.heights}>
          <Check ok={looksRight(r9.heights)}>Can&apos;t be read another way</Check>
        </Tile>
        <Tile title={`Normal round 3: ${n3.count} cubes`} heights={n3.heights}>
          <Check ok={looksRight(n3.heights)}>Can&apos;t be read another way</Check>
        </Tile>
        <Tile title={`Normal round 8: ${n8.count} cubes`} heights={n8.heights}>
          <Check ok={looksRight(n8.heights)}>Can&apos;t be read another way</Check>
        </Tile>
      </div>

      <h2 className="text-xl font-extrabold">5. Every pile</h2>
      <p className="text-sm text-ink-soft">
        Before this page: 1,800 piles checked (60 games of each level, all 10 rounds): 0 could fool
        you, every count in its range, every pattern with all its gaps.
      </p>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={run}
          className="rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground"
        >
          Check 600 more now
        </button>
        {sweep && <span className="text-sm font-bold">{sweep}</span>}
      </div>
    </div>
  );
}
