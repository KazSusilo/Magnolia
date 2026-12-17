// The trumpet lily on Suit Yourself's card backs (#61; the mockup's marks.tsx, exp/card-streak-mockups, "1. Trumpet
// lily", in colour). Only the card backs: the site's logo is pinned (docs/specs/59-suit-yourself.md, Not in scope).

const PINK = "var(--cs-lily)";
const PINK_DEEP = "var(--cs-lily-deep)";
const SOFT = "var(--cs-lily-soft)";
const GOLD = "var(--cs-gold)";

const line = (w = 3) => ({
  fill: "none",
  stroke: "currentColor",
  strokeWidth: w,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
});
const petal = (colour: string, w = 3) => ({ ...line(w), fill: colour });
const anther = (cx: number, cy: number, r: number) => (
  <ellipse
    cx={cx}
    cy={cy}
    rx="3.4"
    ry="2"
    transform={`rotate(${r} ${cx} ${cy})`}
    fill={GOLD}
    stroke="currentColor"
    strokeWidth="1.4"
  />
);

export function TrumpetLily({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden data-mark="trumpet">
      <path d="M50 84 L 50 97" {...line()} />
      <path
        d="M48 66 C 34 64 20 52 12 36 C 10 31 13 28 17 30 C 27 38 38 50 48 66 Z"
        {...petal(SOFT)}
      />
      <path
        d="M52 66 C 66 64 80 52 88 36 C 90 31 87 28 83 30 C 73 38 62 50 52 66 Z"
        {...petal(SOFT)}
      />
      <path d="M50 66 C 41 52 41 30 50 10 C 59 30 59 52 50 66 Z" {...petal(PINK)} />
      <path d="M50 62 C 46 50 41 40 35 32 M50 62 C 54 50 59 40 65 32" {...line(2)} />
      {anther(34, 30, -35)}
      {anther(66, 30, 35)}
      <path d="M50 66 C 46 72 46 80 50 84 C 54 80 54 72 50 66 Z" {...petal(PINK_DEEP, 2.4)} />
    </svg>
  );
}
