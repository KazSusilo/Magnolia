// MOCKUP (exp/card-streak-mockups): logo ideas, a lily or a magnolia, some shaped as an M. Original drawings (simple
// lily outlines as the inspiration, nothing traced). Each draws in currentColor; `filled` adds the petals' tint.

export interface Mark {
  id: string;
  name: string;
  about: string;
  draw: (filled: boolean) => React.ReactNode;
}

const PINK = "#ff9cc5";
const PINK_DEEP = "#e8579c";
const SOFT = "#ffe3ee";
const GOLD = "#ffd43b";

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 3.2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export const MARKS: Mark[] = [
  {
    id: "lily-m",
    name: "A. Lily M",
    about: "Three lily petals make the M: two standing up for its sides, one pointing down for its middle",
    draw: (filled) => (
      <>
        <path d="M24 88 C 11 62 13 34 29 13 C 37 38 37 64 24 88 Z" {...stroke} fill={filled ? PINK : "none"} />
        <path d="M76 88 C 89 62 87 34 71 13 C 63 38 63 64 76 88 Z" {...stroke} fill={filled ? PINK : "none"} />
        <path d="M33 20 C 43 27 48 44 50 66 C 52 44 57 27 67 20 C 56 27 44 27 33 20 Z" {...stroke} fill={filled ? PINK_DEEP : "none"} />
        <path d="M27 30 C 28 48 27 66 24 80 M73 30 C 72 48 73 66 76 80" {...stroke} strokeWidth={1.6} opacity={0.55} />
      </>
    ),
  },
  {
    id: "cup-m",
    name: "B. Lily cup",
    about: "A lily from the side: its rim is the M (two tips and the dip), the stamens peek out of the middle",
    draw: (filled) => (
      <>
        <path d="M50 30 L 50 50 M43 34 C 45 40 47 46 49 52 M57 34 C 55 40 53 46 51 52" {...stroke} strokeWidth={2} />
        <circle cx="50" cy="27" r="3" fill={GOLD} stroke="currentColor" strokeWidth="1.6" />
        <circle cx="42" cy="31" r="3" fill={GOLD} stroke="currentColor" strokeWidth="1.6" />
        <circle cx="58" cy="31" r="3" fill={GOLD} stroke="currentColor" strokeWidth="1.6" />
        <path
          d="M32 80 C 22 62 16 40 12 20 C 26 26 40 38 50 54 C 60 38 74 26 88 20 C 84 40 78 62 68 80 Z"
          {...stroke}
          fill={filled ? PINK : "none"}
        />
        <path d="M12 20 C 7 19 4 23 7 27 M88 20 C 93 19 96 23 93 27" {...stroke} />
        <path d="M50 80 L 50 95 M50 90 C 58 84 66 86 70 82" {...stroke} />
      </>
    ),
  },
  {
    id: "m-lily",
    name: "C. M holding a lily",
    about: "A plain rounded M, with a small lily blooming out of its middle",
    draw: (filled) => (
      <>
        <path d="M18 86 L 25 20 L 50 60 L 75 20 L 82 86" {...stroke} strokeWidth={4.2} />
        <path d="M50 60 C 39 54 34 42 38 30 C 45 38 49 48 50 60 Z" {...stroke} strokeWidth={2.4} fill={filled ? PINK : "none"} />
        <path d="M50 60 C 61 54 66 42 62 30 C 55 38 51 48 50 60 Z" {...stroke} strokeWidth={2.4} fill={filled ? PINK : "none"} />
        <path d="M50 60 C 45 47 46 34 50 24 C 54 34 55 47 50 60 Z" {...stroke} strokeWidth={2.4} fill={filled ? PINK_DEEP : "none"} />
      </>
    ),
  },
  {
    id: "star-lily",
    name: "D. Lily from above",
    about: "A six-petal lily seen from above, with the logo's handwritten M at its heart",
    draw: (filled) => (
      <>
        {[0, 60, 120, 180, 240, 300].map((r, i) => (
          <path
            key={r}
            d="M50 50 C 41 38 43 18 50 5 C 57 18 59 38 50 50 Z"
            {...stroke}
            strokeWidth={2.6}
            fill={filled ? (i % 2 ? PINK : SOFT) : "none"}
            transform={`rotate(${r} 50 50)`}
          />
        ))}
        <circle cx="50" cy="50" r="15" fill={filled ? GOLD : "var(--card, #fff)"} stroke="currentColor" strokeWidth="2.6" />
        <text x="50" y="58" textAnchor="middle" fontSize="24" fontWeight="700" fill="currentColor" style={{ fontFamily: "var(--font-hand)" }}>
          M
        </text>
      </>
    ),
  },
  {
    id: "magnolia",
    name: "E. Magnolia bloom",
    about: "The magnolia itself: three broad cupped petals; their three tips sit like an M's",
    draw: (filled) => (
      <>
        <path d="M48 82 C 26 80 14 60 18 32 C 32 42 44 60 48 82 Z" {...stroke} fill={filled ? SOFT : "none"} />
        <path d="M52 82 C 74 80 86 60 82 32 C 68 42 56 60 52 82 Z" {...stroke} fill={filled ? SOFT : "none"} />
        <path d="M50 14 C 66 26 68 60 50 82 C 32 60 34 26 50 14 Z" {...stroke} fill={filled ? PINK : "none"} />
        <path d="M50 30 C 47 46 47 62 50 76" {...stroke} strokeWidth={1.6} opacity={0.5} />
        <path d="M50 82 L 50 95 M50 91 C 42 86 34 88 30 84" {...stroke} />
      </>
    ),
  },
  {
    id: "one-line",
    name: "F. One-line lily",
    about: "A lily drawn in one unbroken line, like a signature (the two of you, one line)",
    draw: (filled) => (
      <>
        {filled && (
          <path
            d="M50 60 C 38 57 27 46 25 29 C 36 33 45 43 50 54 C 49 40 46 25 50 11 C 54 25 51 40 50 54 C 55 43 64 33 75 29 C 73 46 62 57 50 60 Z"
            fill={PINK}
            opacity={0.55}
          />
        )}
        <path
          d="M50 96 C 49 84 50 72 50 60 C 38 57 27 46 25 29 C 36 33 45 43 50 54 C 49 40 46 25 50 11 C 54 25 51 40 50 54 C 55 43 64 33 75 29 C 73 46 62 57 50 60 M50 84 C 59 77 68 78 76 71 C 67 70 57 73 50 84"
          {...stroke}
        />
      </>
    ),
  },
];

export function MarkSvg({ id, filled = true, className = "" }: { id: string; filled?: boolean; className?: string }) {
  const mark = MARKS.find((m) => m.id === id) ?? MARKS[0]!;
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      {mark.draw(filled)}
    </svg>
  );
}
