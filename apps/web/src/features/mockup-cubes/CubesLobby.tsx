"use client";

// MOCKUP (exp/cube-count-mockups): the game's own page, as Dialed In's: the name, its line, Create / Join, and a
// picture of a round playing. Create and Join go to the game mockup here (no real room).
import { ArrowLeft, Boxes, Ticket } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ChoiceCard } from "@/features/photobooth/PhotoboothLobby";
import { ThemeToggle } from "@/features/theme/theme";
import { CubePile, STYLE } from "./CubeCount";
import { LEVELS, makePile } from "./piles";
import { useMockup } from "./panel";
import { COLOURS } from "@magnolia/shared";

const BLUE = COLOURS.find((c) => c.id === "blue")!;
const PINK = COLOURS.find((c) => c.id === "pink")!;

/** The picture: a round on a loop. It shows, it's gone, you both count, you both lock in, the reveal. */
function CubesPicture() {
  const [t, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((x) => x + 1), 100);
    return () => clearInterval(id);
  }, []);
  const LOOP = 90; // 9 s
  const k = t % LOOP;
  const loop = Math.floor(t / LOOP);
  const pile = makePile(7 + (loop % 5), LEVELS.normal[4 + (loop % 2)]!);
  const phase = k < 20 ? "show" : k < 50 ? "count" : "reveal";
  const youCount = Math.min(pile.count, Math.floor(Math.max(0, k - 22) * 0.7));
  const alexCount = Math.min(pile.count - 1, Math.floor(Math.max(0, k - 24) * 0.6));
  const youIn = k >= 42;
  const alexIn = k >= 46;
  const person = (who: string, c: (typeof COLOURS)[number], v: number, locked: boolean) => (
    <div
      className="flex flex-1 flex-col items-center rounded-[18px] p-2"
      style={{ background: `color-mix(in oklch, ${c.colour} 12%, var(--card))` }}
    >
      <span className="text-xs font-bold" style={{ color: c.ink }}>
        {who} {locked && "🔒"}
      </span>
      <span className="text-3xl font-black tabular-nums">{v}</span>
      {phase === "reveal" && (
        <span className="text-xs font-black text-ink-soft">
          {v === pile.count ? "✓ Spot on" : `${pile.count - v} short`}
        </span>
      )}
    </div>
  );
  return (
    <div className="cc-stone flex flex-col gap-3 rounded-[28px] bg-card p-4 shadow-[0_0_0_2px_var(--border),0_6px_0_var(--edge)]">
      <style>{STYLE}</style>
      <div className="relative aspect-[4/3] overflow-hidden rounded-[20px] bg-[color-mix(in_oklch,var(--primary)_10%,var(--card))]">
        {phase !== "count" ? (
          <div
            key={`${loop}-${phase}`}
            className={`absolute inset-[6%] ${phase === "show" ? "cc-flash-p" : ""}`}
          >
            <CubePile pile={pile} />
          </div>
        ) : (
          <div className="absolute inset-0 grid place-items-center text-lg font-bold text-ink-soft">
            How many cubes?
          </div>
        )}
        {phase === "reveal" && (
          <span className="cc-pop absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-primary px-3 py-0.5 text-lg font-black text-primary-foreground">
            {pile.count} cubes
          </span>
        )}
      </div>
      <div className="flex gap-3">
        {person("You", BLUE, phase === "show" ? 0 : youCount, youIn)}
        {person(
          "Alex",
          PINK,
          phase === "show" ? 0 : phase === "reveal" ? pile.count - 1 : alexCount,
          alexIn,
        )}
      </div>
      <style>{`.cc-flash-p { animation: cc-flash 2000ms linear both }`}</style>
    </div>
  );
}

export function CubesLobby() {
  const name = useMockup("name");
  const router = useRouter();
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
            <p className="mt-3 text-ink-soft">
              Take a quick look, count every cube, sharpest eye takes the win
            </p>
          </header>
          <div className="mx-auto grid max-w-md gap-5 md:mx-0">
            <ChoiceCard
              accent="blue"
              icon={<Boxes className="size-6" />}
              title="Create"
              description="Get a code and share with your partner"
              onClick={() => router.push("/mockup/cubes/game")}
            />
            <ChoiceCard
              accent="pink"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Enter your code and be with your person"
              onClick={() => router.push("/mockup/cubes/game")}
            />
          </div>
        </div>
        <CubesPicture />
      </div>
    </div>
  );
}
