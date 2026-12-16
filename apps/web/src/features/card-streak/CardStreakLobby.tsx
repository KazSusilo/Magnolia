"use client";

// MOCKUP (exp/card-streak-mockups): Card Streak's own page, like Colour Match's: the name and tagline being chosen,
// Create / Join, and a wordless picture (a whole streak dealt on a loop).
import { ArrowLeft, Spade, Ticket } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ThemeToggle } from "@/features/theme/theme";
import { ChoiceCard } from "@/features/photobooth/PhotoboothLobby";
import { choiceText, useMockup } from "@/features/mockup/mockup";
import { panel } from "@/components/ui/styles";
import type { Card } from "./deck";
import { CardBack, PlayingCard, type Look } from "./PlayingCard";

const STREAK: Card[] = [
  { rank: "5", suit: "hearts" },
  { rank: "J", suit: "spades" },
  { rank: "8", suit: "clubs" },
  { rank: "2", suit: "spades" },
];

/** A streak, dealt on a loop: each card lands face down, turns over and lights up; then they clear. */
function StreakPicture({ look }: { look: Look }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setStep((s) => (s + 1) % 11), 900);
    return () => clearInterval(id);
  }, []);
  // Steps: 0 empty; 1..8 two per card (land, turn); 9 all lit; 10 clear.
  const felt = look === "felt";
  return (
    <div
      aria-hidden
      className={`relative p-6 ${felt ? "rounded-[28px] shadow-[0_0_0_2px_#0b4a2c,0_5px_0_#062e1b]" : panel}`}
      style={
        felt
          ? { background: "radial-gradient(120% 90% at 50% 30%, #1d7a4a 0%, #0f5a35 60%, #0b4a2c 100%)" }
          : undefined
      }
    >
      <div className="mb-6 flex justify-between">
        <div className="w-16">
          <div className="aspect-[5/7]">
            <CardBack look={look} />
          </div>
        </div>
        <div className="flex gap-1.5">
          {STREAK.map((c, i) => (
            <span
              key={c.rank + c.suit}
              className={`size-3 rounded-full transition-colors duration-300 ${step >= 2 * i + 2 && step < 10 ? "bg-primary-edge" : felt ? "bg-white/25" : "bg-secondary shadow-[inset_0_0_0_2px_var(--border)]"}`}
            />
          ))}
        </div>
      </div>
      <div className="grid grid-cols-4 gap-3">
        {STREAK.map((c, i) => {
          const dealt = step >= 2 * i + 1 && step < 10;
          const up = step >= 2 * i + 2 && step < 10;
          return (
            <div
              key={c.rank + c.suit}
              className={`aspect-[5/7] rounded-[10%/7%] ${felt ? "border-2 border-dashed border-white/30" : "border-2 border-dashed border-edge"}`}
            >
              {dealt && (
                <PlayingCard
                  card={c}
                  faceUp={up}
                  look={look}
                  className={`cs-pop size-full ${step === 9 ? "shadow-[0_0_0_3px_var(--primary)] rounded-[10%/7%]" : ""}`}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CardStreakLobby() {
  const name = useMockup("name");
  const tagline = choiceText("tagline", useMockup("tagline"));
  const look = useMockup("look") as Look;
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-5 py-10 sm:py-14">
      <div className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-bold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" /> All activities
        </Link>
        <ThemeToggle />
      </div>

      <div className="mt-8 grid flex-1 items-center gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14">
        <div>
          <header className="mb-8 text-center md:text-left">
            <h1 className="text-5xl font-black tracking-tight sm:text-6xl">{name}</h1>
            <p className="mt-3 text-ink-soft">{tagline}</p>
          </header>
          <div className="mx-auto grid max-w-md gap-5 md:mx-0">
            <ChoiceCard
              accent="blue"
              icon={<Spade className="size-6" />}
              title="Create"
              description="Get a code and share with your partner"
              onClick={() => (location.href = "/mockup/card-streak")}
            />
            <ChoiceCard
              accent="pink"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Enter your code and be with your person"
              onClick={() => (location.href = "/mockup/card-streak")}
            />
          </div>
        </div>
        <StreakPicture look={look} />
      </div>
    </div>
  );
}
