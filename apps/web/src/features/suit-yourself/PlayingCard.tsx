"use client";

// A playing card that can turn over (#61 P16; carried over from the mockup's PlayingCard.tsx, exp/card-streak-mockups,
// with its locked-in back: off-white with the gold double frame and the trumpet lily, its dark version in dark mode).
import type { CSSProperties, Ref } from "react";
import { isRed, SUIT_SYMBOL, type Card } from "./cards";
import { TrumpetLily } from "./TrumpetLily";

const FACE_CARD: Record<string, string> = { J: "Jack", Q: "Queen", K: "King", A: "Ace" };

const CORNERS = "rounded-[10%/7%]";

type Face = { className: string; style: CSSProperties; ink: string };
// Light: off-white (not the table's white) with a double frame. Dark: a navy a step lighter than the table, with gold.
const BACK: { light: Face; dark: Face } = {
  light: {
    className:
      "shadow-[inset_0_0_0_1px_var(--cs-back-edge),inset_0_0_0_4px_var(--cs-back),inset_0_0_0_6px_var(--cs-gold-deep),inset_0_0_0_8px_var(--cs-back),inset_0_0_0_9px_var(--cs-gold),0_1px_2px_rgb(0_0_0/0.12)]",
    style: { background: "var(--cs-back)" },
    ink: "var(--cs-back-ink)",
  },
  dark: {
    className:
      "shadow-[inset_0_0_0_1px_var(--cs-back-dark-edge),inset_0_0_0_4px_var(--cs-back-dark),inset_0_0_0_6px_var(--cs-gold),inset_0_0_0_8px_var(--cs-back-dark),inset_0_0_0_9px_rgb(255_212_59/0.6)]",
    style: { background: "var(--cs-back-dark)" },
    ink: "var(--cs-gold)",
  },
};

function BackFace({
  face,
  kind,
  className,
}: {
  face: Face;
  kind: "light" | "dark";
  className: string;
}) {
  return (
    <div
      data-back={kind}
      className={`@container place-items-center ${CORNERS} ${face.className} ${className}`}
      style={{ ...face.style, color: face.ink }}
    >
      {/* (The same share of the card at every size.) */}
      <TrumpetLily className="w-[58%]" />
    </div>
  );
}

/** The card back: off-white with a double frame, its dark version in dark mode. */
export function CardBack({ className = "" }: { className?: string }) {
  return (
    <div className={`relative size-full ${className}`}>
      <BackFace face={BACK.light} kind="light" className="absolute inset-0 grid dark:hidden" />
      <BackFace face={BACK.dark} kind="dark" className="absolute inset-0 hidden dark:grid" />
    </div>
  );
}

export function CardFace({ card, className = "" }: { card: Card; className?: string }) {
  const red = isRed(card);
  const sym = SUIT_SYMBOL[card.suit];
  const colour = red ? "text-[var(--cs-red)]" : "text-[var(--cs-black)]";
  const corner = (
    <span className="flex flex-col items-center leading-[0.9]">
      <span className="text-[1.05em] font-black tracking-tight">{card.rank}</span>
      <span className="text-[0.95em]">{sym}</span>
    </span>
  );
  return (
    <div
      className={`relative size-full rounded-[10%/7%] bg-white shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.12)] ${colour} ${className}`}
    >
      <span className="absolute top-[6%] left-[8%]">{corner}</span>
      <span className="absolute right-[8%] bottom-[6%] rotate-180">{corner}</span>
      <span className="absolute inset-0 grid place-items-center">
        {FACE_CARD[card.rank] && card.rank !== "A" ? (
          <span className="grid h-[52%] w-[50%] place-items-center rounded-[0.3em] border-[0.12em] border-current/40 text-[1.9em] font-black">
            {card.rank}
          </span>
        ) : (
          <span className={card.rank === "A" ? "text-[3.2em]" : "text-[2.3em]"}>{sym}</span>
        )}
      </span>
    </div>
  );
}

/** A card that turns over (0.45 s) between its back and its face; no turning with less motion. */
export function PlayingCard({
  card,
  faceUp,
  className = "",
  style,
  ref,
  testId,
}: {
  card: Card | null;
  faceUp: boolean;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
  testId?: string;
}) {
  const label =
    card && faceUp ? `${FACE_CARD[card.rank] ?? card.rank} of ${card.suit}` : "A card, face down";
  return (
    <div
      ref={ref}
      data-testid={testId}
      data-red={card && faceUp ? String(isRed(card)) : undefined}
      role="img"
      aria-label={label}
      className={`cs-card aspect-[5/7] [perspective:600px] ${className}`}
      style={style}
    >
      <div
        className="relative size-full transition-transform duration-[450ms] ease-out [transform-style:preserve-3d] motion-reduce:transition-none"
        style={{ transform: faceUp ? "rotateY(0deg)" : "rotateY(180deg)" }}
      >
        <div className="absolute inset-0 [backface-visibility:hidden]">
          {card && <CardFace card={card} />}
        </div>
        <div className="absolute inset-0 [backface-visibility:hidden] [transform:rotateY(180deg)]">
          <CardBack />
        </div>
      </div>
    </div>
  );
}
