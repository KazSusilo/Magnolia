"use client";

// MOCKUP (exp/card-streak-mockups): a playing card that can flip, in the two looks being compared.
import type { CSSProperties, Ref } from "react";
import { isRed, SUIT_SYMBOL, type Card } from "./deck";
import { useMockup } from "@/features/mockup/mockup";
import { MarkSvg } from "@/features/brand/marks";

export type Look = "magnolia" | "felt";

const FACE_CARD: Record<string, string> = { J: "Jack", Q: "Queen", K: "King", A: "Ace" };

const CORNERS = "rounded-[10%/7%]";

type Face = { className: string; style: CSSProperties; ink: string };
// Light: off-white (not the table's white) or yellow, each with a double frame. Dark: a navy a step lighter than
// the table, with gold; and a deeper gold for the yellow.
const BACKS: Record<string, { light: Face; dark: Face }> = {
  frame: {
    light: {
      className: "shadow-[inset_0_0_0_1px_#dcd7ea,inset_0_0_0_4px_#f4f2f9,inset_0_0_0_6px_#e0ad00,inset_0_0_0_8px_#f4f2f9,inset_0_0_0_9px_#ffd43b,0_1px_2px_rgb(0_0_0/0.12)]",
      style: { background: "#f4f2f9" },
      ink: "#2a2340",
    },
    dark: {
      className: "shadow-[inset_0_0_0_1px_#4a4170,inset_0_0_0_4px_#332b57,inset_0_0_0_6px_#ffd43b,inset_0_0_0_8px_#332b57,inset_0_0_0_9px_rgb(255_212_59/0.6)]",
      style: { background: "#332b57" },
      ink: "#ffd43b",
    },
  },
  yellow: {
    light: {
      className: "shadow-[inset_0_0_0_1px_#e0ad00,inset_0_0_0_4px_#ffd43b,inset_0_0_0_6px_#fff,inset_0_0_0_8px_#ffd43b,inset_0_0_0_9px_rgb(255_255_255/0.7)]",
      style: { background: "#ffd43b" },
      ink: "#2a2340",
    },
    dark: {
      className: "shadow-[inset_0_0_0_1px_#a8840f,inset_0_0_0_4px_#d9b02a,inset_0_0_0_6px_#2a2340,inset_0_0_0_8px_#d9b02a,inset_0_0_0_9px_rgb(42_35_64/0.6)]",
      style: { background: "#d9b02a" },
      ink: "#2a2340",
    },
  },
};

function BackFace({ face, centre, className }: { face: Face; centre: string; className: string }) {
  return (
    <div className={`@container place-items-center ${CORNERS} ${face.className} ${className}`} style={{ ...face.style, color: face.ink }}>
      {centre === "m" ? (
        // (The handwriting leans right: nudged back so it sits in the middle.)
        <span className="-translate-x-[0.07em] font-hand text-[42cqw] leading-none font-bold">M</span>
      ) : (
        <MarkSvg id={centre} className="w-[58%]" />
      )}
    </div>
  );
}

/** The card back (round 5): off-white or yellow with a double frame, its dark version in dark mode. */
export function CardBack({ className = "" }: { look?: Look; className?: string }) {
  const centre = useMockup("back");
  const back = BACKS.frame!; // Locked in (round 7): off-white with the gold frame.
  return (
    <div className={`relative size-full ${className}`}>
      <BackFace face={back.light} centre={centre} className="absolute inset-0 grid dark:hidden" />
      <BackFace face={back.dark} centre={centre} className="absolute inset-0 hidden dark:grid" />
    </div>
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
