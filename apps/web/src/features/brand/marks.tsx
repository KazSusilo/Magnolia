// MOCKUP (exp/card-streak-mockups), round 5: lily logo ideas. The owner kept the trumpet lily and asked for more like
// a simple lily outline: modern, clean, the flower itself, the stamens showing it's a lily. Original drawings.

export interface Mark {
  id: string;
  name: string;
  about: string;
  draw: (filled: boolean) => React.ReactNode;
}

const PINK = "#ff9cc5";
const PINK_DEEP = "#e8579c";
const SOFT = "#ffd0e3";
const GOLD = "#ffd43b";

const line = (w = 3) => ({
  fill: "none",
  stroke: "currentColor",
  strokeWidth: w,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
});
const petal = (filled: boolean, colour: string, w = 3) => ({ ...line(w), fill: filled ? colour : "none" });
const anther = (cx: number, cy: number, r: number, f: boolean) => (
  <ellipse cx={cx} cy={cy} rx="3.4" ry="2" transform={`rotate(${r} ${cx} ${cy})`} fill={f ? GOLD : "currentColor"} stroke="currentColor" strokeWidth="1.4" />
);

// The open lily's parts (side view, taller than wide like a real lily), shared: the middle petal, and two outer
// petals that rise and curl back at the tips; three stamens reaching out in front.
const MIDDLE = "M50 82 C 41 66 40 38 50 10 C 60 38 59 66 50 82 Z";
const LEFT = "M47 82 C 34 76 24 61 19 41 C 17 34 13 31 9 32 C 13 26 21 28 25 34 C 33 47 40 63 47 82 Z";
const RIGHT = "M53 82 C 66 76 76 61 81 41 C 83 34 87 31 91 32 C 87 26 79 28 75 34 C 67 47 60 63 53 82 Z";
const STAMENS = "M50 74 C 44 62 38 52 31 46 M50 74 C 49 60 51 46 56 36 M50 74 C 56 62 62 52 69 46";
const ANTHERS = (f: boolean) => (
  <>
    {anther(31, 45, 60, f)}
    {anther(56, 35, 20, f)}
    {anther(69, 45, -60, f)}
  </>
);

export const MARKS: Mark[] = [
  {
    id: "trumpet",
    name: "1. Trumpet lily (your favourite so far)",
    about: "Three petals opening, the outer two curling back, stamens reaching out",
    draw: (f) => (
      <>
        <path d="M50 84 L 50 97" {...line()} />
        <path d="M48 66 C 34 64 20 52 12 36 C 10 31 13 28 17 30 C 27 38 38 50 48 66 Z" {...petal(f, SOFT)} />
        <path d="M52 66 C 66 64 80 52 88 36 C 90 31 87 28 83 30 C 73 38 62 50 52 66 Z" {...petal(f, SOFT)} />
        <path d="M50 66 C 41 52 41 30 50 10 C 59 30 59 52 50 66 Z" {...petal(f, PINK)} />
        <path d="M50 62 C 46 50 41 40 35 32 M50 62 C 54 50 59 40 65 32" {...line(2)} />
        {anther(34, 30, -35, f)}
        {anther(66, 30, 35, f)}
        <path d="M50 66 C 46 72 46 80 50 84 C 54 80 54 72 50 66 Z" {...petal(f, PINK_DEEP, 2.4)} />
      </>
    ),
  },
  {
    id: "open",
    name: "2. Open lily, clean",
    about: "Just the flower: three petals, the tips curling back, three stamens in front",
    draw: (f) => (
      <>
        <path d={LEFT} {...petal(f, SOFT)} />
        <path d={RIGHT} {...petal(f, SOFT)} />
        <path d={MIDDLE} {...petal(f, PINK)} />
        <path d={STAMENS} {...line(1.8)} />
        {ANTHERS(f)}
      </>
    ),
  },
  {
    id: "open-stem",
    name: "3. Open lily on a stem",
    about: "The clean lily with a short stem and one leaf",
    draw: (f) => (
      <g transform="translate(50 50) scale(0.86) translate(-50 -54)">
        <path d="M50 82 L 50 106 M50 98 C 58 92 66 92 72 86 C 66 98 58 100 50 98" {...line(2.6)} />
        <path d={LEFT} {...petal(f, SOFT)} />
        <path d={RIGHT} {...petal(f, SOFT)} />
        <path d={MIDDLE} {...petal(f, PINK)} />
        <path d={STAMENS} {...line(1.8)} />
        {ANTHERS(f)}
      </g>
    ),
  },
  {
    id: "six",
    name: "4. Six-petal lily (side)",
    about: "The three front petals, two behind them peeking out, and the stamens: the fuller outline",
    draw: (f) => (
      <>
        <path d="M46 76 C 37 62 31 44 32 22 C 40 34 45 50 48 68" {...petal(f, SOFT, 2.4)} />
        <path d="M54 76 C 63 62 69 44 68 22 C 60 34 55 50 52 68" {...petal(f, SOFT, 2.4)} />
        <path d={LEFT} {...petal(f, SOFT)} />
        <path d={RIGHT} {...petal(f, SOFT)} />
        <path d={MIDDLE} {...petal(f, PINK)} />
        <path d={STAMENS} {...line(1.8)} />
        {ANTHERS(f)}
      </>
    ),
  },
  {
    id: "mono",
    name: "5. One-colour lily",
    about: "Solid petals in one colour, with thin lines left open between them: like a stamp, crisp when tiny",
    draw: () => (
      <>
        <path d={LEFT} fill="currentColor" />
        <path d={RIGHT} fill="currentColor" />
        <path d={MIDDLE} fill="currentColor" stroke="var(--card, #fff)" strokeWidth="3.4" />
        <path d="M50 72 C 46 62 44 54 43 46 M50 72 C 50 60 50 48 50 38 M50 72 C 54 62 56 54 57 46" fill="none" stroke="var(--card, #fff)" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="43" cy="44" r="2.4" fill="var(--card, #fff)" />
        <circle cx="50" cy="36" r="2.4" fill="var(--card, #fff)" />
        <circle cx="57" cy="44" r="2.4" fill="var(--card, #fff)" />
      </>
    ),
  },
  {
    id: "fine",
    name: "6. Fine-line lily",
    about: "Thin lines, a centre vein in each petal and a few freckles, like a botanical sketch kept simple",
    draw: (f) => (
      <>
        <path d={LEFT} {...petal(f, SOFT, 2)} />
        <path d={RIGHT} {...petal(f, SOFT, 2)} />
        <path d={MIDDLE} {...petal(f, PINK, 2)} />
        <path d="M50 76 C 48 58 48 38 50 22 M45 78 C 35 70 27 58 22 42 M55 78 C 65 70 73 58 78 42" {...line(1.1)} opacity={0.6} />
        {[
          [47, 30],
          [53, 40],
          [47, 52],
          [28, 50],
          [72, 50],
        ].map(([x, y]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" fill="currentColor" />
        ))}
        <path d={STAMENS} {...line(1.3)} />
        {ANTHERS(f)}
      </>
    ),
  },
];

export function MarkSvg({ id, filled = true, className = "" }: { id: string; filled?: boolean; className?: string }) {
  const mark = MARKS.find((m) => m.id === id);
  if (!mark)
    return (
      <span className={`grid place-items-center font-hand font-bold ${className}`} aria-hidden>
        M
      </span>
    );
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      {mark.draw(filled)}
    </svg>
  );
}
