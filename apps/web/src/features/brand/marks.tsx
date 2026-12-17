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
  // Round 8 (the owner's two reference pictures: bold outline lily icons): one bold even line, pointed almond
  // petals around a centre, stamens on thin stalks with round tips. Drawn fresh in that style, not traced. Petals are
  // filled with the page's colour so the ones in front neatly cover the ones behind; in colour, a soft pink.
  {
    id: "bold-five",
    name: "3. Five petals, ringed stamens",
    about: "Five pointed petals, the lower two in front, three stamens with ringed tips",
    draw: (f) => (
      <g transform="translate(0 4)">
          <path d="M50 50 Q 29 28.0 50 6 Q 71 28.0 50 50 Z" {...line(4.2)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(148 50 50)" />
          <path d="M50 50 Q 29 28.0 50 6 Q 71 28.0 50 50 Z" {...line(4.2)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(-148 50 50)" />
          <path d="M50 50 Q 29 28.0 50 6 Q 71 28.0 50 50 Z" {...line(4.2)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(76 50 50)" />
          <path d="M50 50 Q 29 28.0 50 6 Q 71 28.0 50 50 Z" {...line(4.2)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(-76 50 50)" />
          <path d="M50 50 Q 28 26.0 50 2 Q 72 26.0 50 50 Z" {...line(4.2)} fill={f ? "#ff9cc5" : "var(--card, #fff)"} transform="rotate(0 50 50)" />
          <g transform="rotate(-11 50 52)"><path d="M50 52 L 50 27" {...line(3.4)} /><circle cx="50" cy="22" r="5" fill="var(--card, #fff)" stroke="currentColor" strokeWidth="3.4" /></g>
          <g transform="rotate(11 50 52)"><path d="M50 52 L 50 27" {...line(3.4)} /><circle cx="50" cy="22" r="5" fill="var(--card, #fff)" stroke="currentColor" strokeWidth="3.4" /></g>
      </g>
    ),
  },
  {
    id: "bold-six",
    name: "4. Six petals, veins and dots",
    about: "Six pointed petals, a short vein in each, three stamens with dotted tips",
    draw: (f) => (
      <g transform="translate(0 4)">
          <path d="M50 50 Q 31 27.0 50 4 Q 69 27.0 50 50 Z" {...line(4)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(60 50 50)" />
          <path d="M50 50 Q 31 27.0 50 4 Q 69 27.0 50 50 Z" {...line(4)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(180 50 50)" />
          <path d="M50 50 Q 31 27.0 50 4 Q 69 27.0 50 50 Z" {...line(4)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(300 50 50)" />
          <path d="M50 50 Q 31 27.0 50 4 Q 69 27.0 50 50 Z" {...line(4)} fill={f ? "#ff9cc5" : "var(--card, #fff)"} transform="rotate(0 50 50)" />
          <path d="M50 50 Q 31 27.0 50 4 Q 69 27.0 50 50 Z" {...line(4)} fill={f ? "#ff9cc5" : "var(--card, #fff)"} transform="rotate(120 50 50)" />
          <path d="M50 50 Q 31 27.0 50 4 Q 69 27.0 50 50 Z" {...line(4)} fill={f ? "#ff9cc5" : "var(--card, #fff)"} transform="rotate(240 50 50)" />
          <path d="M50 37.12 L 50 17.800000000000004" {...line(3.2)} transform="rotate(60 50 50)" />
          <path d="M50 37.12 L 50 17.800000000000004" {...line(3.2)} transform="rotate(180 50 50)" />
          <path d="M50 37.12 L 50 17.800000000000004" {...line(3.2)} transform="rotate(300 50 50)" />
          <path d="M50 37.12 L 50 17.800000000000004" {...line(3.2)} transform="rotate(120 50 50)" />
          <path d="M50 37.12 L 50 17.800000000000004" {...line(3.2)} transform="rotate(240 50 50)" />
          <g transform="rotate(-24 50 52)"><path d="M50 52 L 50 30" {...line(3)} /><circle cx="50" cy="26.6" r="4.4" fill="currentColor" /></g>
          <g transform="rotate(0 50 52)"><path d="M50 52 L 50 30" {...line(3)} /><circle cx="50" cy="26.6" r="4.4" fill="currentColor" /></g>
          <g transform="rotate(24 50 52)"><path d="M50 52 L 50 30" {...line(3)} /><circle cx="50" cy="26.6" r="4.4" fill="currentColor" /></g>
      </g>
    ),
  },
  {
    id: "bold-layers",
    name: "5. Two layers of three",
    about: "Three wide petals behind, three slimmer in front, and two ringed stamens: plain and balanced",
    draw: (f) => (
      <g transform="translate(0 4)">
          <path d="M50 50 Q 27 27.0 50 4 Q 73 27.0 50 50 Z" {...line(4.2)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(60 50 50)" />
          <path d="M50 50 Q 27 27.0 50 4 Q 73 27.0 50 50 Z" {...line(4.2)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(180 50 50)" />
          <path d="M50 50 Q 27 27.0 50 4 Q 73 27.0 50 50 Z" {...line(4.2)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(300 50 50)" />
          <path d="M50 50 Q 34 29.0 50 8 Q 66 29.0 50 50 Z" {...line(4.2)} fill={f ? "#ff9cc5" : "var(--card, #fff)"} transform="rotate(0 50 50)" />
          <path d="M50 50 Q 34 29.0 50 8 Q 66 29.0 50 50 Z" {...line(4.2)} fill={f ? "#ff9cc5" : "var(--card, #fff)"} transform="rotate(120 50 50)" />
          <path d="M50 50 Q 34 29.0 50 8 Q 66 29.0 50 50 Z" {...line(4.2)} fill={f ? "#ff9cc5" : "var(--card, #fff)"} transform="rotate(240 50 50)" />
          <g transform="rotate(-12 50 52)"><path d="M50 52 L 50 28" {...line(3.2)} /><circle cx="50" cy="23.4" r="4.6" fill="var(--card, #fff)" stroke="currentColor" strokeWidth="3.2" /></g>
          <g transform="rotate(12 50 52)"><path d="M50 52 L 50 28" {...line(3.2)} /><circle cx="50" cy="23.4" r="4.6" fill="var(--card, #fff)" stroke="currentColor" strokeWidth="3.2" /></g>
      </g>
    ),
  },
  {
    id: "bold-small",
    name: "6. Bold and small",
    about: "The fewest lines: three petals and two dotted stamens, extra bold so it reads in a browser tab",
    draw: (f) => (
      <g transform="translate(0 4)">
          <path d="M50 50 Q 28 28.0 50 6 Q 72 28.0 50 50 Z" {...line(5.6)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(112 50 50)" />
          <path d="M50 50 Q 28 28.0 50 6 Q 72 28.0 50 50 Z" {...line(5.6)} fill={f ? "#ffd0e3" : "var(--card, #fff)"} transform="rotate(-112 50 50)" />
          <path d="M50 50 Q 27 26.0 50 2 Q 73 26.0 50 50 Z" {...line(5.6)} fill={f ? "#ff9cc5" : "var(--card, #fff)"} transform="rotate(0 50 50)" />
          <g transform="rotate(-13 50 52)"><path d="M50 52 L 50 27" {...line(4)} /><circle cx="50" cy="23" r="5" fill="currentColor" /></g>
          <g transform="rotate(13 50 52)"><path d="M50 52 L 50 27" {...line(4)} /><circle cx="50" cy="23" r="5" fill="currentColor" /></g>
      </g>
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
