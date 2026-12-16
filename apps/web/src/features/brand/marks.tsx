// MOCKUP (exp/card-streak-mockups), round 4: logo ideas, a simple lily (no M; the owner: "just a simple yet nice
// lily"). Original drawings. Lines in currentColor; `filled` adds the petals' pinks (the site's pink) and a gold heart.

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

export const MARKS: Mark[] = [
  {
    id: "trumpet",
    name: "1. Trumpet lily",
    about: "The classic lily from the side: three petals opening, the outer two curling back, stamens reaching out",
    draw: (f) => (
      <>
        <path d="M50 84 L 50 97" {...line()} />
        <path d="M48 66 C 34 64 20 52 12 36 C 10 31 13 28 17 30 C 27 38 38 50 48 66 Z" {...petal(f, SOFT)} />
        <path d="M52 66 C 66 64 80 52 88 36 C 90 31 87 28 83 30 C 73 38 62 50 52 66 Z" {...petal(f, SOFT)} />
        <path d="M50 66 C 41 52 41 30 50 10 C 59 30 59 52 50 66 Z" {...petal(f, PINK)} />
        <path d="M50 62 C 46 50 41 40 35 32 M50 62 C 54 50 59 40 65 32" {...line(2)} />
        <ellipse cx="34" cy="30" rx="3.4" ry="2.2" fill={f ? GOLD : "none"} stroke="currentColor" strokeWidth="1.6" transform="rotate(-35 34 30)" />
        <ellipse cx="66" cy="30" rx="3.4" ry="2.2" fill={f ? GOLD : "none"} stroke="currentColor" strokeWidth="1.6" transform="rotate(35 66 30)" />
        <path d="M50 66 C 46 72 46 80 50 84 C 54 80 54 72 50 66 Z" {...petal(f, PINK_DEEP, 2.4)} />
      </>
    ),
  },
  {
    id: "star",
    name: "2. Open lily (from the front)",
    about: "Six petals in a star, the way you'd look into a lily, with a gold heart; reads well tiny",
    draw: (f) => (
      <>
        {[0, 60, 120, 180, 240, 300].map((r, i) => (
          <path
            key={r}
            d={i % 2 ? "M50 50 C 44 40 44 24 50 10 C 56 24 56 40 50 50 Z" : "M50 50 C 42 40 41 20 50 5 C 59 20 58 40 50 50 Z"}
            {...petal(f, i % 2 ? SOFT : PINK, 2.6)}
            transform={`rotate(${r} 50 50)`}
          />
        ))}
        {[30, 90, 150, 210, 270, 330].map((r) => (
          <path key={r} d="M50 50 L 50 38" {...line(1.6)} transform={`rotate(${r} 50 50)`} />
        ))}
        <circle cx="50" cy="50" r="5" fill={f ? GOLD : "none"} stroke="currentColor" strokeWidth="2" />
      </>
    ),
  },
  {
    id: "calla",
    name: "3. Calla lily",
    about: "One curled petal around a gold spike: the simplest lily shape, elegant and easy to spot in a tab",
    draw: (f) => (
      <>
        <path d="M50 97 C 50 90 50 84 50 80" {...line()} />
        {/* The flower: a funnel opening upwards, its far edge rising to a point, its near lip rolled down. */}
        <path
          d="M50 80 C 40 70 30 52 30 36 C 30 30 33 26 38 25 C 48 23 60 18 72 8 C 74 22 72 40 64 56 C 60 66 55 74 50 80 Z"
          {...petal(f, PINK)}
        />
        <path d="M38 25 C 44 32 52 34 62 30" {...line(2.4)} />
        <path d="M50 64 C 49 54 50 44 54 34" {...line(5)} stroke={f ? GOLD : "currentColor"} />
      </>
    ),
  },
  {
    id: "pair",
    name: "4. Bud and bloom",
    about: "One stem, two flowers: a closed bud and an open lily leaning together (the two of you)",
    draw: (f) => (
      <>
        <path d="M50 97 C 50 84 47 72 40 62 M50 84 C 54 76 59 68 63 60" {...line()} />
        <path d="M40 62 C 31 52 31 36 38 24 C 46 35 48 51 40 62 Z" {...petal(f, SOFT)} />
        <path d="M63 60 C 55 56 48 47 46 36 C 55 40 60 49 63 60 Z" {...petal(f, SOFT)} />
        <path d="M63 60 C 71 56 78 47 80 36 C 71 40 66 49 63 60 Z" {...petal(f, SOFT)} />
        <path d="M63 60 C 58 47 58 36 63 24 C 68 36 68 47 63 60 Z" {...petal(f, PINK)} />
        <path d="M50 88 C 40 84 32 86 26 82 C 34 78 44 80 50 88 Z" {...petal(f, "#9fd3a8", 2.4)} />
      </>
    ),
  },
  {
    id: "simple",
    name: "5. Simple three-petal lily",
    about: "Three pointed petals and two leaves, flat and even: the most 'icon' of the set",
    draw: (f) => (
      <>
        <path d="M50 74 L 50 94" {...line()} />
        <path d="M47 74 C 32 72 20 60 16 40 C 31 45 42 57 47 74 Z" {...petal(f, SOFT)} />
        <path d="M53 74 C 68 72 80 60 84 40 C 69 45 58 57 53 74 Z" {...petal(f, SOFT)} />
        <path d="M50 74 C 39 60 39 36 50 12 C 61 36 61 60 50 74 Z" {...petal(f, PINK)} />
        <path d="M50 88 C 42 82 34 82 28 78 M50 88 C 58 82 66 82 72 78" {...line(2.6)} />
      </>
    ),
  },
  {
    id: "line",
    name: "6. One-line lily",
    about: "A lily drawn in a single unbroken line, stem to petals, like a signature",
    draw: (f) => (
      <>
        {f && <path d="M50 60 C 37 57 26 45 23 28 C 35 32 45 42 50 53 C 48 39 46 24 50 11 C 54 24 52 39 50 53 C 55 42 65 32 77 28 C 74 45 63 57 50 60 Z" fill={PINK} opacity={0.6} />}
        <path
          d="M50 96 C 49 84 50 72 50 60 C 37 57 26 45 23 28 C 21 25 19 26 18 29 M23 28 C 35 32 45 42 50 53 C 48 39 46 24 50 11 C 54 24 52 39 50 53 C 55 42 65 32 77 28 C 79 25 81 26 82 29 M77 28 C 74 45 63 57 50 60 M50 82 C 58 76 67 76 74 70"
          {...line()}
        />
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
