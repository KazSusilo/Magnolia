"use client";

// MOCKUP (exp/card-streak-mockups): a playing card that can flip, in the two looks being compared.
import type { CSSProperties, Ref } from "react";
import { isRed, SUIT_SYMBOL, type Card } from "./deck";

export type Look = "magnolia" | "felt";

const FACE_CARD: Record<string, string> = { J: "Jack", Q: "Queen", K: "King", A: "Ace" };

export function CardBack({ look, className = "" }: { look: Look; className?: string }) {
  return look === "magnolia" ? (
    <div
      className={`grid size-full place-items-center rounded-[10%/7%] bg-primary shadow-[inset_0_0_0_3px_var(--primary-edge)] ${className}`}
      style={{
        backgroundImage:
          "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.28) 0 6px, transparent 6px 12px)",
      }}
    >
      <span className="rounded-full bg-primary px-1.5 font-hand text-[1.6em] leading-none font-bold text-primary-foreground">
        M
      </span>
    </div>
  ) : (
    <div
      className={`size-full rounded-[10%/7%] bg-[#8e1b2c] shadow-[inset_0_0_0_3px_#fff,inset_0_0_0_5px_#8e1b2c,inset_0_0_0_6px_rgb(255_255_255/0.6)] ${className}`}
      style={{
        backgroundImage:
          "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.16) 0 2px, transparent 2px 8px), repeating-linear-gradient(-45deg, rgb(255 255 255 / 0.16) 0 2px, transparent 2px 8px)",
      }}
    />
  );
}

export function CardFace({ card, className = "" }: { card: Card; className?: string }) {
  const red = isRed(card);
  const sym = SUIT_SYMBOL[card.suit];
  const colour = red ? "text-[#c8253a]" : "text-[#1f1b2e]";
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
  look,
  className = "",
  style,
  ref,
  testId,
}: {
  card: Card | null;
  faceUp: boolean;
  look: Look;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<HTMLDivElement>;
  testId?: string;
}) {
  const label = card && faceUp ? `${FACE_CARD[card.rank] ?? card.rank} of ${card.suit}` : "A card, face down";
  return (
    <div
      ref={ref}
      data-testid={testId}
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
          <CardBack look={look} />
        </div>
      </div>
    </div>
  );
}
