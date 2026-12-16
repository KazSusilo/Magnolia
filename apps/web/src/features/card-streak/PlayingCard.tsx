"use client";

// MOCKUP (exp/card-streak-mockups): a playing card that can flip, in the two looks being compared.
import type { CSSProperties, Ref } from "react";
import { isRed, SUIT_SYMBOL, type Card } from "./deck";
import { useMockup } from "@/features/mockup/mockup";
import { MarkSvg } from "@/features/brand/marks";

export type Look = "magnolia" | "felt";

const FACE_CARD: Record<string, string> = { J: "Jack", Q: "Queen", K: "King", A: "Ace" };

const CORNERS = "rounded-[10%/7%]";

type Face = { className: string; style: CSSProperties; seal: string; ink: string };
const INK = "#2a2340";
const NIGHT = "#231e3a";
const BACKS: Record<string, { light: Face; dark: Face }> = {
  stripes: {
    light: {
      className: "bg-primary shadow-[inset_0_0_0_3px_var(--primary-edge)]",
      style: { backgroundImage: "repeating-linear-gradient(45deg, rgb(255 255 255 / 0.28) 0 6px, transparent 6px 12px)" },
      seal: "bg-primary",
      ink: INK,
    },
    dark: {
      className: "shadow-[inset_0_0_0_3px_#ffd43b]",
      style: { background: NIGHT, backgroundImage: "repeating-linear-gradient(45deg, rgb(255 212 59 / 0.16) 0 6px, transparent 6px 12px)" },
      seal: "bg-[#231e3a] shadow-[0_0_0_2px_#ffd43b]",
      ink: "#ffd43b",
    },
  },
  frame: {
    light: {
      className: "bg-white shadow-[inset_0_0_0_3px_#fff,inset_0_0_0_5px_#e0ad00,inset_0_0_0_7px_#fff,inset_0_0_0_8px_#ffd43b]",
      style: {},
      seal: "bg-[#fff8dc] shadow-[0_0_0_2px_#ffd43b]",
      ink: INK,
    },
    dark: {
      className: "shadow-[inset_0_0_0_3px_#231e3a,inset_0_0_0_5px_#ffd43b,inset_0_0_0_7px_#231e3a,inset_0_0_0_8px_rgb(255_212_59/0.6)]",
      style: { background: NIGHT },
      seal: "bg-[#2e2750] shadow-[0_0_0_2px_#ffd43b]",
      ink: "#ffd43b",
    },
  },
  lattice: {
    light: {
      className: "shadow-[inset_0_0_0_3px_#ffd43b]",
      style: {
        background: "#fff8e1",
        backgroundImage:
          "repeating-linear-gradient(45deg, rgb(224 173 0 / 0.35) 0 1px, transparent 1px 9px), repeating-linear-gradient(-45deg, rgb(224 173 0 / 0.35) 0 1px, transparent 1px 9px)",
      },
      seal: "bg-[#fff8e1] shadow-[0_0_0_2px_#ffd43b]",
      ink: INK,
    },
    dark: {
      className: "shadow-[inset_0_0_0_3px_#ffd43b]",
      style: {
        background: NIGHT,
        backgroundImage:
          "repeating-linear-gradient(45deg, rgb(255 212 59 / 0.28) 0 1px, transparent 1px 9px), repeating-linear-gradient(-45deg, rgb(255 212 59 / 0.28) 0 1px, transparent 1px 9px)",
      },
      seal: "bg-[#231e3a] shadow-[0_0_0_2px_#ffd43b]",
      ink: "#ffd43b",
    },
  },
  sunburst: {
    light: {
      className: "shadow-[inset_0_0_0_3px_var(--primary-edge)]",
      style: { background: "repeating-conic-gradient(from 0deg at 50% 50%, #ffd43b 0 9deg, #ffe680 9deg 18deg)" },
      seal: "bg-primary shadow-[0_0_0_2px_var(--primary-edge)]",
      ink: INK,
    },
    dark: {
      className: "shadow-[inset_0_0_0_3px_#ffd43b]",
      style: { background: "repeating-conic-gradient(from 0deg at 50% 50%, #231e3a 0 9deg, #2f2852 9deg 18deg)" },
      seal: "bg-[#231e3a] shadow-[0_0_0_2px_#ffd43b]",
      ink: "#ffd43b",
    },
  },
  inset: {
    light: {
      className: "bg-primary shadow-[inset_0_0_0_5px_#ffd43b,inset_0_0_0_7px_#fff]",
      style: {},
      seal: "bg-primary",
      ink: INK,
    },
    dark: {
      className: "shadow-[inset_0_0_0_5px_#231e3a,inset_0_0_0_7px_#ffd43b]",
      style: { background: NIGHT },
      seal: "bg-[#231e3a]",
      ink: "#ffd43b",
    },
  },
};

function BackFace({ face, centre, className }: { face: Face; centre: string; className: string }) {
  return (
    <div className={`place-items-center ${CORNERS} ${face.className} ${className}`} style={face.style}>
      <span className={`grid aspect-square w-[68%] place-items-center rounded-full ${face.seal}`} style={{ color: face.ink }}>
        {centre === "m" ? (
          <span className="font-hand text-[1.7em] leading-none font-bold">M</span>
        ) : (
          <MarkSvg id={centre} className="w-[84%]" />
        )}
      </span>
    </div>
  );
}

/** The card back (round 4): a design, a dark version for dark mode (or the same), the M or a lily in the middle. */
export function CardBack({ className = "" }: { look?: Look; className?: string }) {
  const centre = useMockup("back");
  const back = BACKS[useMockup("backBg")] ?? BACKS.stripes!;
  const darkToo = useMockup("backDark") === "dark";
  return (
    <div className={`relative size-full ${className}`}>
      <BackFace face={back.light} centre={centre} className={`absolute inset-0 grid ${darkToo ? "dark:hidden" : ""}`} />
      {darkToo && <BackFace face={back.dark} centre={centre} className="absolute inset-0 hidden dark:grid" />}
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
