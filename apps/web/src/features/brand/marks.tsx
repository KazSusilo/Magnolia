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
  // Round 6 (the owner: "simplistic, easy"; the rest were too busy): single lines, one weight, no fill. In colour
  // ("filled") the petals' line turns the site's pink.
  {
    id: "line-trumpet",
    name: "2. The trumpet, in lines",
    about: "Your trumpet, kept to one even line: three petals, two stamens, a short stem",
    draw: (f) => {
      const p = { ...line(2.6), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <>
          <path d="M50 70 L 50 94" {...line(2.6)} />
          <path d="M48 70 C 34 66 21 54 13 37 C 11 32 14 29 18 31 C 28 39 39 52 48 70 Z" {...p} />
          <path d="M52 70 C 66 66 79 54 87 37 C 89 32 86 29 82 31 C 72 39 61 52 52 70 Z" {...p} />
          <path d="M50 70 C 42 55 42 32 50 12 C 58 32 58 55 50 70 Z" {...p} />
          <path d="M50 64 C 46 52 41 42 35 34 M50 64 C 54 52 59 42 65 34" {...line(1.8)} />
          <circle cx="34" cy="32" r="2.6" fill="currentColor" />
          <circle cx="66" cy="32" r="2.6" fill="currentColor" />
        </>
      );
    },
  },
  {
    id: "line-bloom",
    name: "3. Just the bloom",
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
  {
    id: "line-open",
    name: "4. Open petals",
    about: "The petals drawn as single strokes that don't close: lighter, more like a sketch",
    draw: (f) => {
      const p = { ...line(2.8), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <g transform="translate(0 6)">
          <path d="M50 80 C 33 74 20 58 15 38 C 14 33 10 31 7 33" {...p} />
          <path d="M50 80 C 67 74 80 58 85 38 C 86 33 90 31 93 33" {...p} />
          <path d="M50 80 C 41 62 42 36 50 12 C 58 36 59 62 50 80" {...p} />
          <path d="M50 72 C 45 58 39 48 32 40 M50 72 C 55 58 61 48 68 40" {...line(2)} />
          <circle cx="31" cy="38" r="3" fill="currentColor" />
          <circle cx="69" cy="38" r="3" fill="currentColor" />
        </g>
      );
    },
  },
  {
    id: "line-tilt",
    name: "5. Tilted, on a stem",
    about: "The bloom leaning a little on a curved stem with one leaf, like it's turning to someone",
    draw: (f) => {
      const p = { ...line(2.6), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <>
          <path d="M44 66 C 46 78 44 88 38 96 M43 84 C 52 82 60 76 64 68 C 56 70 48 76 43 84" {...line(2.4)} />
          <g transform="rotate(18 46 62)">
            <path d="M44 64 C 31 60 19 49 12 33 C 10 28 13 25 17 27 C 26 35 36 47 44 64 Z" {...p} />
            <path d="M48 64 C 61 60 73 49 80 33 C 82 28 79 25 75 27 C 66 35 56 47 48 64 Z" {...p} />
            <path d="M46 64 C 39 50 39 29 46 10 C 53 29 53 50 46 64 Z" {...p} />
            <path d="M46 58 C 42 47 37 38 31 31 M46 58 C 50 47 55 38 61 31" {...line(1.8)} />
            <circle cx="30" cy="29" r="2.6" fill="currentColor" />
            <circle cx="62" cy="29" r="2.6" fill="currentColor" />
          </g>
        </>
      );
    },
  },
  {
    id: "line-front",
    name: "6. From the front, in lines",
    about: "Six plain petals and three stamens, one even line: the shape you'd see looking into a lily",
    draw: (f) => {
      const p = { ...line(2.4), stroke: f ? PINK_DEEP : "currentColor" };
      return (
        <>
          {[0, 60, 120, 180, 240, 300].map((r) => (
            <path key={r} d="M50 50 C 43 39 43 22 50 8 C 57 22 57 39 50 50" {...p} transform={`rotate(${r} 50 50)`} />
          ))}
          {[20, 140, 260].map((r) => (
            <g key={r} transform={`rotate(${r} 50 50)`}>
              <path d="M50 50 L 50 34" {...line(1.8)} />
              <circle cx="50" cy="32" r="2.4" fill="currentColor" />
            </g>
          ))}
        </>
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
