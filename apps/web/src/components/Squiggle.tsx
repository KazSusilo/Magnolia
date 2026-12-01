/** Hand-drawn underline that fades from pink to blue (the two partners' colours). */
export function Squiggle({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 240 16"
      fill="none"
      preserveAspectRatio="none"
      className={className}
    >
      <defs>
        <linearGradient id="squiggle-gradient" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0%" stopColor="var(--color-pink)" />
          <stop offset="100%" stopColor="var(--color-blue)" />
        </linearGradient>
      </defs>
      <path
        d="M3 10 C 30 2, 50 14, 80 8 S 130 2, 160 9 S 210 14, 237 6"
        stroke="url(#squiggle-gradient)"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}
