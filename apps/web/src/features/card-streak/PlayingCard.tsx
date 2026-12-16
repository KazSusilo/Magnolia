"use client";

// MOCKUP (exp/card-streak-mockups): a playing card that can flip, in the two looks being compared.
import type { CSSProperties, Ref } from "react";
import { isRed, SUIT_SYMBOL, type Card } from "./deck";
import { useMockup } from "@/features/mockup/mockup";

export type Look = "magnolia" | "felt";

const FACE_CARD: Record<string, string> = { J: "Jack", Q: "Queen", K: "King", A: "Ace" };

const CORNERS = "rounded-[10%/7%]";

/** The Magnolia table's card backs being compared (the panel's "Card back"). */
function MagnoliaBack({ back }: { back: string }) {
  switch (back) {
    case "bloom":
      return (
        <div
          className={`grid size-full place-items-center ${CORNERS} bg-[#e9e2ff] shadow-[inset_0_0_0_3px_#c9bbff]`}
          style={{ backgroundImage: "radial-gradient(rgb(124 92 255 / 0.18) 1.2px, transparent 1.6px)", backgroundSize: "9px 9px" }}
        >
          <svg viewBox="-12 -12 24 24" className="w-[55%]" aria-hidden>
            {[0, 72, 144, 216, 288].map((r) => (
              <ellipse key={r} cx="0" cy="-5.5" rx="3.6" ry="6" fill="#ff9cc5" stroke="#b3264f" strokeWidth="0.6" transform={`rotate(${r})`} />
            ))}
            <circle r="2.4" fill="#ffd43b" stroke="#e0ad00" strokeWidth="0.6" />
          </svg>
        </div>
      );
    case "duo":
      return (
        <div
          className={`grid size-full place-items-center ${CORNERS} shadow-[inset_0_0_0_3px_#fff]`}
          style={{ background: "linear-gradient(135deg, #ffd43b 0 50%, #ff9cc5 50% 100%)" }}
        >
          <span className="grid aspect-square w-[42%] place-items-center rounded-full bg-white text-[1.3em] text-[#e0457b] shadow-[0_2px_0_rgb(0_0_0/0.12)]">♥</span>
        </div>
      );
    case "night":
      return (
        <div
          className={`grid size-full place-items-center ${CORNERS} bg-[#2a2340] shadow-[inset_0_0_0_3px_#ffd43b]`}
          style={{
            backgroundImage:
              "radial-gradient(#ffd43b 1px, transparent 1.4px), radial-gradient(rgb(255 212 59 / 0.5) 0.8px, transparent 1.2px)",
            backgroundSize: "14px 14px, 9px 9px",
            backgroundPosition: "0 0, 4px 6px",
          }}
        >
          <span className="rounded-full bg-[#2a2340] px-1.5 font-hand text-[1.6em] leading-none font-bold text-[#ffd43b]">M</span>
        </div>
      );
    case "frame":
      return (
        <div className={`grid size-full place-items-center ${CORNERS} bg-white shadow-[inset_0_0_0_3px_#fff,inset_0_0_0_5px_#e0ad00,inset_0_0_0_7px_#fff,inset_0_0_0_8px_#ffd43b]`}>
          <span className="grid aspect-square w-[46%] place-items-center rounded-full bg-primary font-hand text-[1.5em] leading-none font-bold text-primary-foreground shadow-[inset_0_0_0_2px_#e0ad00]">
            M
          </span>
        </div>
      );
    case "grid":
      return (
        <div
          className={`grid size-full place-items-center ${CORNERS} bg-[#f6f3ff] shadow-[inset_0_0_0_3px_#d6ccff]`}
          style={{
            backgroundImage:
              "linear-gradient(rgb(124 92 255 / 0.16) 1px, transparent 1px), linear-gradient(90deg, rgb(124 92 255 / 0.16) 1px, transparent 1px)",
            backgroundSize: "8px 8px",
          }}
        >
          <span className="grid aspect-square w-[42%] place-items-center rounded-full bg-primary font-hand text-[1.4em] leading-none font-bold text-primary-foreground shadow-[0_2px_0_#e0ad00]">
            M
          </span>
        </div>
      );
    default:
      return (
        <div
          className={`grid size-full place-items-center ${CORNERS} bg-primary shadow-[inset_0_0_0_3px_var(--primary-edge)]`}
          style={{ backgroundImage: "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.28) 0 6px, transparent 6px 12px)" }}
        >
          <span className="rounded-full bg-primary px-1.5 font-hand text-[1.6em] leading-none font-bold text-primary-foreground">M</span>
        </div>
      );
  }
}

export function CardBack({ look, className = "" }: { look: Look; className?: string }) {
  const back = useMockup("back");
  return look === "magnolia" ? (
    <div className={`size-full ${CORNERS} ${className}`}>
      <MagnoliaBack back={back} />
    </div>
  ) : (
    <div
      className={`size-full ${CORNERS} bg-[#8e1b2c] shadow-[inset_0_0_0_3px_#fff,inset_0_0_0_5px_#8e1b2c,inset_0_0_0_6px_rgb(255_255_255/0.6)] ${className}`}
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
