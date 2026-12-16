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
    name: "1. Trumpet lily (yours to keep)",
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
  // Round 6 (the owner: "simplistic, easy"; the rest were too busy): single lines, one weight, no fill. In colour
  // ("filled") the petals' line turns the site's pink.
  {
    id: "line-bloom",
    name: "2. Just the bloom (yours to keep)",
    about: "The same lily without a stem: the smallest it can be and still read as a lily",
    draw: (f) => {
      const p = { ...line(2.8), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <g transform="translate(0 8)">
          <path d="M48 76 C 33 72 19 59 11 40 C 9 34 12 31 16 33 C 27 42 39 57 48 76 Z" {...p} />
          <path d="M52 76 C 67 72 81 59 89 40 C 91 34 88 31 84 33 C 73 42 61 57 52 76 Z" {...p} />
          <path d="M50 76 C 41 59 41 33 50 10 C 59 33 59 59 50 76 Z" {...p} />
          <path d="M50 69 C 46 56 40 45 33 36 M50 69 C 54 56 60 45 67 36" {...line(2)} />
          <circle cx="32" cy="34" r="3" fill="currentColor" />
          <circle cx="68" cy="34" r="3" fill="currentColor" />
        </g>
      );
    },
  },
  // Round 7 (the owner's two examples: minimal outline lily icons): one bold, even line, as few shapes as possible,
  // the stamens with dots to say "lily". No fill; in colour only the line turns pink.
  {
    id: "icon-side",
    name: "3. Lily icon",
    about: "One bold line: three petals with their tips flicking back, two stamens rising out of the middle",
    draw: (f) => {
      const p = { ...line(4.2), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <g transform="translate(0 4)">
          <path d="M50 80 C 41 64 41 40 50 20 C 59 40 59 64 50 80 Z" {...p} />
          <path d="M46 80 C 30 76 18 62 14 44 C 13 39 10 37 6 38" {...p} />
          <path d="M54 80 C 70 76 82 62 86 44 C 87 39 90 37 94 38" {...p} />
          <path d="M44 66 C 36 56 31 44 31 30 M56 66 C 64 56 69 44 69 30" {...line(3)} />
          <circle cx="31" cy="25" r="4" fill="currentColor" />
          <circle cx="69" cy="25" r="4" fill="currentColor" />
        </g>
      );
    },
  },
  {
    id: "icon-stem",
    name: "4. Lily icon on a stem",
    about: "The same bold lily, smaller, on a stem with two leaves: the classic flower icon shape",
    draw: (f) => {
      const p = { ...line(4), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <>
          <path d="M50 60 L 50 96 M50 84 C 40 82 33 76 30 68 M50 78 C 60 76 67 70 70 62" {...line(3.6)} />
          <g transform="translate(50 36) scale(0.64) translate(-50 -50)">
            <path d="M50 84 C 41 68 41 42 50 20 C 59 42 59 68 50 84 Z" {...p} strokeWidth={6} />
            <path d="M46 84 C 30 80 18 66 14 48 C 13 43 10 41 6 42" {...p} strokeWidth={6} />
            <path d="M54 84 C 70 80 82 66 86 48 C 87 43 90 41 94 42" {...p} strokeWidth={6} />
            <path d="M44 70 C 36 60 31 48 31 34 M56 70 C 64 60 69 48 69 34" {...line(4.4)} />
            <circle cx="31" cy="28" r="5.6" fill="currentColor" />
            <circle cx="69" cy="28" r="5.6" fill="currentColor" />
          </g>
        </>
      );
    },
  },
  {
    id: "icon-front",
    name: "5. Lily icon, from the front",
    about: "Six pointed petals around three stamens, in one bold line",
    draw: (f) => {
      const p = { ...line(3.6), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <>
          {[0, 60, 120, 180, 240, 300].map((r) => (
            <path key={r} d="M50 50 C 43 40 43 24 50 10 C 57 24 57 40 50 50" {...p} transform={`rotate(${r} 50 50)`} />
          ))}
          {[0, 120, 240].map((r) => (
            <g key={r} transform={`rotate(${r} 50 50)`}>
              <path d="M50 50 L 50 37" {...line(2.6)} />
              <circle cx="50" cy="34" r="3.2" fill="currentColor" />
            </g>
          ))}
        </>
      );
    },
  },
  {
    id: "icon-fine",
    name: "6. Delicate lily",
    about: "The lily icon in a fine line, with a third stamen: lighter, like the minimalist outline",
    draw: (f) => {
      const p = { ...line(2), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <g transform="translate(0 4)">
          <path d="M50 80 C 41 64 41 40 50 20 C 59 40 59 64 50 80 Z" {...p} />
          <path d="M46 80 C 30 76 18 62 14 44 C 13 39 10 37 6 38" {...p} />
          <path d="M54 80 C 70 76 82 62 86 44 C 87 39 90 37 94 38" {...p} />
          <path d="M45 68 C 37 58 32 46 32 32 M55 68 C 63 58 68 46 68 32 M50 68 C 50 56 51 44 53 34" {...line(1.5)} />
          <circle cx="32" cy="28" r="2.6" fill="currentColor" />
          <circle cx="68" cy="28" r="2.6" fill="currentColor" />
        </g>
      );
    },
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
