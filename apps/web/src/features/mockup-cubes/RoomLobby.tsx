"use client";

// MOCKUP (exp/cube-count-mockups), round 4: the room's lobby with Stacked in the picker (the real picker, the real
// activities; Stacked fifth). Picking Stacked and pressing Ready goes to the game mockup. Round 10: the cameras life
// size (the real lobby's sizes), the tabs Versus and Co-op in three places, and Random picking from the open tab.
import { Boxes, LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { ROLL_MS } from "@magnolia/shared";
import { useEffect, useState, type CSSProperties } from "react";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { ActivityPicker } from "@/features/lobby/ActivityPicker";
import { ThemeToggle } from "@/features/theme/theme";
import { BLUE, PINK, type Colour } from "./draw";
import { ABOUT, CATEGORY_NAMES, NAME, useMockup } from "./panel";

/** The real lobby's cameras (RoomView's LOBBY_CAMERAS_HEIGHT, 27.5rem), less the tabs' row (3.5rem). */
const now = () => Date.now();
const random = () => Math.random();
const CAMERAS_HEIGHT = { row: "calc(100dvh - 31rem)" };

function Camera({ who, colour }: { who: string; colour: Colour }) {
  return (
    <figure
      className="halo relative aspect-[4/3] flex-1 rounded-[22px] bg-card"
      style={{ "--person-color": colour.colour } as CSSProperties}
    >
      <div
        className="absolute inset-0 grid place-items-center overflow-hidden rounded-[20px]"
        style={{
          background: `linear-gradient(160deg, color-mix(in oklch, ${colour.colour} 30%, var(--muted)), var(--muted))`,
        }}
      >
        <span className="text-6xl font-black text-foreground/25">
          {who === "You" ? "You" : who[0]}
        </span>
      </div>
      <figcaption className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--on-video)] px-3 py-1 text-sm font-bold text-[var(--on-video-foreground)]">
        <span className="size-2.5 rounded-full" style={{ background: colour.colour }} />
        {who}
      </figcaption>
    </figure>
  );
}

export function RoomLobby() {
  // Locked in (round 11): the tabs in a row of their own, Random at its end.
  const height = CAMERAS_HEIGHT.row;
  const camerasWidth = `max(calc(${height} * 8 / 3 + 1rem), 47rem)`;
  const wide = useMockup("width") === "match";
  const router = useRouter();
  const activities = [...LOBBY_ACTIVITIES];
  activities.splice(4, 0, {
    id: "cubes",
    name: NAME,
    line: ABOUT,
    time: "About 4 minutes",
    available: true,
    preview: false,
    group: "play",
    icon: Boxes,
  });
  const [mine, setMine] = useState("cubes");
  const [theirs, setTheirs] = useState("cubes");
  const [roll, setRoll] = useState<{ activity: string; at: number } | null>(null);
  // Random from the open tab only (round 10): in Co-op, only what's out there (Photobooth, for now).
  const onRandom = (tab: string) => {
    const from = activities.filter(
      (a) => a.available && !a.preview && (tab === "all" || a.group === tab),
    );
    const activity = from[Math.floor(random() * from.length)]!.id;
    setRoll({ activity, at: now() });
    setTimeout(() => {
      setMine(activity);
      setTheirs(activity);
      setReady({ me: false, partner: false });
    }, ROLL_MS);
  };
  const [ready, setReady] = useState({ me: false, partner: false });
  // The pretend partner picks Stacked too, and is ready a moment after you.
  useEffect(() => {
    if (!ready.me || ready.partner) return;
    const id = setTimeout(() => setReady((r) => ({ ...r, partner: true })), 900);
    return () => clearTimeout(id);
  }, [ready]);
  useEffect(() => {
    if (ready.me && ready.partner && mine === "cubes") {
      const id = setTimeout(() => router.push("/mockup/cubes/game"), 600);
      return () => clearTimeout(id);
    }
  }, [ready, mine, router]);
  return (
    <div className="relative mx-auto flex min-h-dvh max-w-[90rem] flex-1 flex-col px-4 pt-3 pb-5 sm:px-8">
      <header className="glass-bar sticky top-3 z-40 -mx-2 flex items-center justify-between gap-2 rounded-[28px] px-3 py-3 sm:-mx-5 sm:px-6 sm:py-3.5">
        <span className="pt-0.5 pb-1 font-hand text-[28px] leading-none font-bold sm:text-[34px]">
          Magnolia
        </span>
        <div className="flex items-center gap-1.5 sm:gap-2.5">
          <span className="inline-flex h-10 items-center gap-1.5 px-2 text-sm font-bold text-muted-foreground">
            <LogOut aria-hidden className="size-4" /> Leave
          </span>
          <span className="rounded-full bg-secondary px-3 py-2 font-legible text-sm font-bold">
            MAG-NOLI
          </span>
          <ThemeToggle />
        </div>
      </header>
      <main className="mx-auto mt-6 flex w-full flex-col items-center">
        <div className="flex w-full gap-4" style={{ maxWidth: camerasWidth }}>
          <Camera who="You" colour={BLUE} />
          <Camera who="Partner" colour={PINK} />
        </div>
        <div
          className={`w-full ${wide ? "" : "max-w-5xl"}`}
          style={wide ? { maxWidth: `max(${camerasWidth}, 64rem)` } : undefined}
        >
          <ActivityPicker
            activities={activities}
            mine={mine}
            theirs={theirs}
            myColour={BLUE.colour}
            partnerColour={PINK.colour}
            partnerName="Partner"
            onPick={setMine}
            ready={ready}
            clash={ready.me && ready.partner && mine !== theirs}
            onReady={(r) => setReady((x) => ({ ...x, me: r }))}
            roll={roll}
            onRandom={onRandom}
            // (The mockup shows the tabs now; the real lobby has them from 7 activities, #30 P16.)
            groupNames={CATEGORY_NAMES}
            tabsFrom={1}
            randomBeside
            wide={wide}
            rollInTab
          />
        </div>
      </main>
    </div>
  );
}
