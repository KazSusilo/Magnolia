"use client";

// MOCKUP (exp/doodle-mockups), round 5: Doodle everywhere else, as Stacked is on main today. The real pieces where
// they can be used as they are (the home page's ActivityGrid and cards, the lobby's ActivityPicker, ChoiceCard,
// RejoinCard), with Doodle switched on here only (activities.ts is unchanged: Doodle is still Coming soon on main).
// - Home: the Doodle card live, sixth, blue, the Brush, "Draw to your heart's content on the same canvas" (round 6).
// - Doodle's own page (/draw in the real one): the name, a tagline, Create / Join, and the looping picture. Create and
//   Join don't make a room here: they go to the mockup's lobby.
// - The lobby: Doodle in All and Co-op, pickable, its card (the about line, "As long as you like"), Random, Ready as
//   the other games; both Ready, straight to a blank White page.
import { COLOURS, ROLL_MS, type RollTab } from "@magnolia/shared";
import { ArrowLeft, Brush, Heart, LogOut, Ticket } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Squiggle } from "@/components/Squiggle";
import { ActivityGrid } from "@/features/activities/ActivityGrid";
import { ACTIVITIES, LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { ActivityPicker } from "@/features/lobby/ActivityPicker";
import { ChoiceCard } from "@/features/photobooth/PhotoboothLobby";
import { RejoinCard } from "@/features/photobooth/RejoinCard";
import { RoomChip } from "@/features/rooms/RoomChip";
import { ThemeToggle } from "@/features/theme/theme";
import { APP_VERSION } from "@/lib/version";
import { jump, OPTIONS, useOption, type Surface } from "./options";
import { DoodlePicture } from "./Picture";
import { Tile } from "./parts";

const ME = COLOURS.find((c) => c.id === "blue")!;
const THEM = COLOURS.find((c) => c.id === "pink")!;
const HERE = "/mockups/doodle";

/** Doodle as it would be once it's live (only here). */
const LIVE = ACTIVITIES.map((a) =>
  a.id === "draw"
    ? {
        ...a,
        status: "available" as const,
        href: `${HERE}?at=page`,
        // (Round 6, the owner's line for the home card.)
        description: "Draw to your heart's content on the same canvas",
      }
    : a,
);

export function Surfaces({ at, name }: { at: Surface; name: string }) {
  if (at === "home") return <Home />;
  if (at === "page") return <DoodlePage name={name} />;
  return <Lobby key={at} partnerPicked={at === "lobby-partner"} name={name} />;
}

/** The home page (app/page.tsx), with the Doodle card live. */
function Home() {
  return (
    <div className="relative mx-auto flex min-h-dvh max-w-5xl flex-col px-5 py-12 sm:py-20">
      <ThemeToggle className="absolute top-5 right-5" />
      <header className="mb-12 text-center sm:mb-16">
        <h1 className="relative inline-block font-hand text-7xl font-bold sm:text-8xl">
          Magnolia
          <Squiggle className="absolute -bottom-2 left-0 h-4 w-full" />
        </h1>
        <p className="mt-6 text-lg">Be together, wherever</p>
        <p className="mt-1 text-sm text-ink-soft">Pick an activity, share your code, have fun</p>
      </header>
      <main className="flex-1">
        <h2 className="sr-only">Activities</h2>
        <ActivityGrid activities={LIVE} />
      </main>
      <footer className="mt-16 flex items-center justify-center gap-1.5 text-sm font-bold text-ink-soft">
        made for connection
        <Heart aria-hidden className="size-4 fill-pink text-pink" />
      </footer>
      <p className="absolute right-5 bottom-5 flex flex-col items-end gap-0.5 text-xs text-ink-soft">
        v{APP_VERSION}
        <Link href="/privacy" className="underline-offset-2 hover:underline">
          Privacy
        </Link>
      </p>
    </div>
  );
}

/** Doodle's own page (as StackedLobby): back to all activities, the name and tagline, Create / Join, the picture. */
function DoodlePage({ name }: { name: string }) {
  const tagline = useOption("tagline");
  const erase = useOption("erase");
  const line = OPTIONS.tagline.choices.find(([k]) => k === tagline)![1];
  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-5 py-10 sm:py-14">
      <div className="flex items-center justify-between">
        <a
          href={`${HERE}?at=home`}
          className="inline-flex items-center gap-1.5 rounded-md text-sm font-bold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="size-4" /> All activities
        </a>
        <ThemeToggle />
      </div>
      <div className="mt-8 grid flex-1 items-center gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-14">
        <div>
          <header className="mb-8 text-center md:text-left">
            <h1 className="text-5xl font-black tracking-tight sm:text-6xl">Doodle</h1>
            <p className="mt-3 text-ink-soft">{line}</p>
          </header>
          <div className="mx-auto grid max-w-md gap-5 md:mx-0">
            <RejoinCard />
            {/* (In the mockup, Create and Join go to the lobby: no room is made.) */}
            <ChoiceCard
              accent="blue"
              icon={<Brush className="size-6" />}
              title="Create"
              description="Get a code and share with your partner"
              onClick={() => jump("lobby")}
            />
            <ChoiceCard
              accent="pink"
              icon={<Ticket className="size-6" />}
              title="Join"
              description="Enter your code and be with your person"
              onClick={() => jump("lobby-partner")}
            />
          </div>
        </div>
        <DoodlePicture erase={erase} name={name || "Partner"} />
      </div>
    </div>
  );
}

// (RoomView's lobby cameras' size, #67 / #73.)
const CAMS_H = "calc(100dvh - 31.75rem)";
const CAMS_W = `max(calc(${CAMS_H} * 8 / 3 + 1rem), 47rem)`;

/** The room's lobby (RoomView's Lobby and the real ActivityPicker), with a pretend partner. */
function Lobby({ partnerPicked, name }: { partnerPicked: boolean; name: string }) {
  const about = useOption("about");
  const frozen = useFreeze();
  const line = OPTIONS.about.choices.find(([k]) => k === about)![1];
  const activities = LOBBY_ACTIVITIES.map((a) =>
    a.id === "draw" ? { ...a, available: true, preview: false, line } : a,
  );
  // Co-op with Doodle picked by you both; or your partner picked Doodle and you're still on Photobooth.
  const [mine, setMine] = useState(partnerPicked ? "photobooth" : "draw");
  const [theirs, setTheirs] = useState("draw");
  const [ready, setReady] = useState({ me: false, partner: false });
  const [roll, setRoll] = useState<{ activity: string; at: number; tab?: RollTab } | null>(null);
  const rolls = useRef(0);
  const root = useRef<HTMLDivElement>(null);
  // (The Co-op tab, picked as you arrive in the first one.)
  useEffect(() => {
    if (partnerPicked) return;
    const id = setTimeout(() => {
      root.current?.querySelector<HTMLButtonElement>('[role="tab"]:nth-child(3)')?.click();
    }, 30);
    return () => clearTimeout(id);
  }, [partnerPicked]);
  // Your partner: Ready a moment after you (once you've both picked the same).
  useEffect(() => {
    if (frozen || !ready.me || ready.partner || mine !== theirs) return;
    const id = setTimeout(() => setReady((r) => ({ ...r, partner: true })), 1400);
    return () => clearTimeout(id);
  }, [ready, mine, theirs, frozen]);
  // Both Ready on Doodle: straight to a blank White page.
  useEffect(() => {
    if (!(ready.me && ready.partner && mine === theirs)) return;
    const id = setTimeout(() => jump(mine === "draw" ? "start" : "lobby"), 500);
    return () => clearTimeout(id);
  }, [ready, mine, theirs]);
  const pick = (id: string) => {
    setMine(id);
    setReady({ me: false, partner: false });
  };
  // Random: the first time in Co-op it lands on Doodle, then it takes turns (the room picks for real).
  const onRandom = (tab: RollTab) => {
    const pool = activities.filter(
      (a) => a.available && !a.preview && (tab === "all" || a.group === tab),
    );
    if (!pool.length) return;
    const start = pool.findIndex((a) => a.id === "draw");
    const to = pool[(Math.max(0, start) + rolls.current++) % pool.length]!.id;
    setRoll({ activity: to, at: Date.now(), tab });
    setTimeout(() => {
      setMine(to);
      setTheirs(to);
      setReady({ me: false, partner: false });
    }, ROLL_MS);
  };
  const tiles = (
    <div className="grid grid-cols-2 gap-4">
      <Tile who={name || "Partner"} pal={THEM} wide />
      <Tile who="You" pal={ME} wide />
    </div>
  );
  return (
    <div
      ref={root}
      className="relative mx-auto flex min-h-dvh max-w-[90rem] flex-1 flex-col px-4 pt-3 pb-5 sm:px-8"
    >
      <header className="glass-bar sticky top-3 z-40 -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-[28px] px-3 py-3 sm:-mx-5 sm:px-6 sm:py-3.5 lg:grid lg:grid-cols-[auto_1fr_auto]">
        <span className="pt-0.5 pb-1 font-hand text-[28px] leading-none font-bold sm:text-[34px]">
          Magnolia
        </span>
        <span className="hidden lg:block" />
        <div className="flex items-center gap-1.5 sm:gap-2.5 lg:justify-self-end">
          <a
            href={`${HERE}?at=page`}
            aria-label="Leave room"
            className="inline-flex h-10 items-center gap-1.5 rounded-full px-2 text-sm font-bold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogOut aria-hidden className="size-4" />{" "}
            <span className="sr-only sm:not-sr-only">Leave</span>
          </a>
          <RoomChip code="MAG-NOLI" link="http://127.0.0.1:3001/room/MAGNOLI" />
          <ThemeToggle />
        </div>
      </header>
      <main className="flex flex-col">
        <div className="mx-auto mt-6 flex w-full flex-col items-center">
          <h1 className="sr-only">Your room</h1>
          <div className="w-full" style={{ maxWidth: CAMS_W }}>
            <section aria-label="Booth">{tiles}</section>
          </div>
          <div className="w-full" style={{ maxWidth: `max(${CAMS_W}, 64rem)` }}>
            <ActivityPicker
              activities={activities}
              mine={mine}
              theirs={theirs}
              myColour={ME.colour}
              partnerColour={THEM.colour}
              partnerName={name}
              onPick={pick}
              ready={ready}
              onReady={(r) => setReady((x) => ({ ...x, me: r }))}
              you="guest"
              roll={roll}
              onRandom={onRandom}
            />
          </div>
        </div>
      </main>
    </div>
  );
}

function useFreeze() {
  const [f] = useState(
    () => typeof location !== "undefined" && new URLSearchParams(location.search).has("freeze"),
  );
  return f;
}
