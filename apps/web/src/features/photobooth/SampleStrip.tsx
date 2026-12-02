/**
 * Illustrated sample photo strips for the lobby preview, drawn in SVG so they stay crisp at any size.
 * Pink = one partner, blue = the other. Swap for real strips later if we want.
 */

type Expression = "smile" | "wink" | "laugh" | "surprised" | "kiss";
type Hair = "curls" | "fringe";
type Accent = "pink" | "blue";

const BG: Record<Accent, string> = { pink: "bg-pink-tint", blue: "bg-blue-tint" };

function Face({ expression }: { expression: Expression }) {
  const eyes =
    expression === "wink" ? (
      <>
        <path d="M23.5 19 L27.5 19" />
        <circle cx="34" cy="19" r="1.2" fill="currentColor" stroke="none" />
      </>
    ) : expression === "laugh" ? (
      <>
        <path d="M23.5 19.5 Q25.5 17 27.5 19.5" />
        <path d="M32.5 19.5 Q34.5 17 36.5 19.5" />
      </>
    ) : expression === "surprised" ? (
      <>
        <circle cx="26" cy="19" r="1.6" />
        <circle cx="34" cy="19" r="1.6" />
      </>
    ) : (
      <>
        <circle cx="26" cy="19" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="34" cy="19" r="1.2" fill="currentColor" stroke="none" />
      </>
    );

  const mouth =
    expression === "laugh" ? (
      <path d="M25 23.5 Q30 30.5 35 23.5 Z" fill="currentColor" />
    ) : expression === "surprised" ? (
      <circle cx="30" cy="25.5" r="2" />
    ) : expression === "kiss" ? (
      <path d="M28.5 24.5 Q31.5 25.5 28.8 26.5 Q31.5 27.5 28.5 28.5" />
    ) : (
      <path d="M25.5 24 Q30 28 34.5 24" />
    );

  return (
    <>
      {eyes}
      {mouth}
    </>
  );
}

function Person({ expression, hair }: { expression: Expression; hair: Hair }) {
  return (
    <svg
      viewBox="0 0 60 45"
      preserveAspectRatio="xMidYMax slice"
      className="h-full w-full text-ink"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 46 C 14 34, 46 34, 48 46" fill="var(--color-paper)" />
      <circle cx="30" cy="21" r="11" fill="var(--color-paper)" />
      {hair === "curls" ? (
        <path d="M19.5 18 Q20 9 26 10.5 Q28 7 32 9.5 Q36 7.5 38 11 Q42 13 40.5 18" />
      ) : (
        <path d="M19.2 19 Q21 9.5 30 10 Q39 9.5 40.8 19 Q35 14 30 15.5 Q25 14 19.2 19" />
      )}
      <Face expression={expression} />
      {expression === "kiss" && (
        <path
          d="M45 10 C 45 8, 48 8, 48 10.5 C 48 8, 51 8, 51 10 C 51 12.5, 48 14, 48 15 C 48 14, 45 12.5, 45 10 Z"
          fill="var(--color-pink)"
          stroke="none"
        />
      )}
    </svg>
  );
}

const SHOTS: Array<{ a: Expression; b: Expression }> = [
  { a: "smile", b: "smile" },
  { a: "wink", b: "laugh" },
  { a: "surprised", b: "surprised" },
  { a: "kiss", b: "laugh" },
];

function StripFrame({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-sm border-[1.5px] border-ink bg-paper p-2 pb-1 shadow-[4px_4px_0_0_var(--color-ink)] ${className}`}
    >
      {children}
      <div className="flex items-baseline justify-between px-0.5 pt-1.5 pb-0.5">
        <span className="font-hand text-lg leading-none font-bold">Magnolia</span>
        <span className="font-mono text-[9px] text-ink-soft">2026.02.14</span>
      </div>
    </div>
  );
}

/** Classic layout: 2 columns (one per partner) x 4 rows. */
export function ClassicStrip({ className }: { className?: string }) {
  return (
    <StripFrame className={className}>
      <div className="grid grid-cols-2 gap-1.5">
        {SHOTS.flatMap((shot, i) => [
          <Cell key={`a${i}`} accent="pink">
            <Person expression={shot.a} hair="curls" />
          </Cell>,
          <Cell key={`b${i}`} accent="blue">
            <Person expression={shot.b} hair="fringe" />
          </Cell>,
        ])}
      </div>
    </StripFrame>
  );
}

/** Half-shots layout: each frame is both partners' halves side by side, like one camera. */
export function HalfShotStrip({ className }: { className?: string }) {
  return (
    <StripFrame className={className}>
      <div className="grid gap-1.5">
        {SHOTS.map((shot, i) => (
          <div
            key={i}
            className="grid aspect-[4/3] grid-cols-2 overflow-hidden rounded-[2px] border border-ink"
          >
            <div className={BG.pink}>
              <Person expression={shot.a} hair="curls" />
            </div>
            <div className={`${BG.blue} border-l border-dashed border-ink/40`}>
              <Person expression={shot.b} hair="fringe" />
            </div>
          </div>
        ))}
      </div>
    </StripFrame>
  );
}

function Cell({ accent, children }: { accent: Accent; children: React.ReactNode }) {
  return (
    <div className={`aspect-[4/3] overflow-hidden rounded-[2px] border border-ink ${BG[accent]}`}>
      {children}
    </div>
  );
}

/** The two strips overlapping at a slight tilt, like prints on a desk. */
export function StripPreview() {
  return (
    <div
      role="img"
      aria-label="Sample photo strips: a classic two-column strip and a half-shots strip."
      className="relative mx-auto flex w-full max-w-[19rem] items-start justify-center py-6 sm:max-w-[26rem]"
    >
      <ClassicStrip className="w-[56%] -rotate-[5deg]" />
      <HalfShotStrip className="relative -ml-[6%] mt-12 w-[40%] rotate-[4deg]" />
    </div>
  );
}
