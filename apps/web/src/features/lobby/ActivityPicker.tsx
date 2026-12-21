"use client";

import { ROLL_MS, type ActivityGroup, type RollTab } from "@magnolia/shared";
import { Clock, Shuffle, Users, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { button, panel } from "@/components/ui/styles";
import { DifferNote } from "@/features/photobooth/LayoutStep";

/** One activity as the lobby shows it. */
export interface PickerActivity {
  id: string;
  name: string;
  /** Two lines at most, so the panel never outgrows the list (#30 P14). */
  line: string;
  time: string;
  available: boolean;
  /** Switched on early for trying it locally (#57): not counted for Random (the lobby's layout is part 3's). */
  preview?: boolean;
  group: ActivityGroup;
  icon?: LucideIcon;
}

/** Random appears once this many are available (#30 P17). */
export const RANDOM_FROM = 2;

/**
 * The tabs (#67 P1), always shown, in this order: All, Versus (`play`), Co-op (`make`). A group with nothing in it
 * has no tab (Spend time, today).
 */
const GROUPS: Array<{ id: RollTab; name: string }> = [
  { id: "all", name: "All" },
  { id: "play", name: "Versus" },
  { id: "make", name: "Co-op" },
  { id: "time", name: "Spend time" },
];

function Dots({
  mine,
  theirs,
  me,
  them,
  size = "size-5",
}: {
  mine: boolean;
  theirs: boolean;
  me: string;
  them: string;
  size?: string;
}) {
  return (
    <span aria-hidden className="flex -space-x-1.5">
      {mine && (
        <span className={`${size} rounded-full ring-2 ring-card`} style={{ background: me }} />
      )}
      {theirs && (
        <span className={`${size} rounded-full ring-2 ring-card`} style={{ background: them }} />
      )}
    </span>
  );
}

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
  );
}

/**
 * Random's roll (#30 P17): a highlight runs through the list, fast then slowing down, landing on the room's choice
 * ROLL_MS after the roll started by the room's clock (`clockOffset`: the room's time minus this computer's). Keyed
 * on the roll's start, so another room update mid-roll (a new copy of the same roll) doesn't restart or freeze it.
 * Returns the id lit now (null when not rolling) and the id it landed on, if this screen watched it land.
 */
function useRoll(
  order: string[],
  roll: { activity: string; at: number } | null,
  clockOffset: number,
  onStart: () => void,
): { lit: string | null; landed: string | null; settled: boolean } {
  const [lit, setLit] = useState<string | null>(null);
  const [landed, setLanded] = useState<string | null>(null);
  // Which roll has finished (or was already over): until then the panel keeps the pick from before it.
  const [doneAt, setDoneAt] = useState<number | null>(null);
  const at = roll?.at ?? null;
  const activity = roll?.activity ?? null;
  const start = useRef(onStart);
  useEffect(() => {
    start.current = onStart;
  });
  useEffect(() => {
    if (at === null || activity === null) return;
    const left = ROLL_MS - (Date.now() + clockOffset - at);
    if (left <= 100) {
      // An old roll (back in the lobby later): nothing to play or announce.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDoneAt(at);
      return;
    }
    start.current();
    if (reducedMotion() || order.length === 0) {
      setLanded(activity);
      setDoneAt(at);
      return;
    }
    const target = Math.max(0, order.indexOf(activity));
    const steps = order.length * 2 + target + 1;
    const raw = Array.from({ length: steps }, (_, i) => 45 + 260 * ((i + 1) / steps) ** 3);
    const scale = (left - 80) / raw.reduce((a, b) => a + b, 0);
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    let t = 0;
    raw.forEach((d, i) => {
      timers.push(setTimeout(() => setLit(order[i % order.length]!), t));
      t += d * scale;
    });
    timers.push(
      setTimeout(() => {
        setLit(null);
        setLanded(activity);
        setDoneAt(at);
      }, left),
    );
    return () => {
      timers.forEach(clearTimeout);
      setLit(null);
    };
    // (Keyed on the roll itself, its start and where it lands: not on the object, which every update replaces.)
  }, [at, activity, clockOffset, order]);
  return { lit, landed, settled: at === null || doneAt === at };
}

/**
 * The lobby's picker (#30 P13–P17): the activities as pills in a well on the left, your pick described on the right
 * with Ready (when you both picked the same) or "Go to Sam's pick" (when you didn't). Each of you has a dot on your
 * own pick. Above them, the tabs (All, Versus, Co-op) and Random (#67 P1, P2); Random only once it's useful.
 */
export function ActivityPicker({
  activities,
  mine,
  theirs,
  myColour,
  partnerColour,
  partnerName,
  onPick,
  ready,
  onReady,
  roll,
  onRandom,
  clash = false,
  you = "host",
  clockOffset = 0,
  headingRef,
}: {
  activities: PickerActivity[];
  mine: string;
  /** Your partner's pick; null when you're alone. */
  theirs: string | null;
  myColour: string;
  partnerColour: string;
  partnerName: string;
  onPick: (id: string) => void;
  ready: { me: boolean; partner: boolean };
  /** You both selected different ones (#32 P12). */
  clash?: boolean;
  /** Your seat: which half of a pick's ring is yours (#32 round 4). */
  you?: "host" | "guest";
  onReady: (ready: boolean) => void;
  /** #67 P4: with the tab it was pressed in (both screens go to it; All when not said). */
  roll: { activity: string; at: number; tab?: RollTab } | null;
  /** #67 P4: Random, from the tab you're in. */
  onRandom: (tab: RollTab) => void;
  /** The room's clock minus this computer's (ms), so the roll plays on the room's time. */
  clockOffset?: number;
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  const [tab, setTab] = useState<RollTab>("all");
  // #67 P1: the tabs always show (no more "from 7 activities"); a group with none in it has no tab.
  const groups = GROUPS.filter((g) => g.id === "all" || activities.some((a) => a.group === g.id));
  const random = activities.filter((a) => a.available && !a.preview).length >= RANDOM_FROM;
  // #67 P4: the roll plays through the tab it was pressed in, and both screens go to it (and stay once it lands).
  const rollTab: RollTab = groups.some((g) => g.id === roll?.tab) ? roll!.tab! : "all";
  const order = useMemo(
    () => activities.filter((a) => rollTab === "all" || a.group === rollTab).map((a) => a.id),
    [activities, rollTab],
  );
  const {
    lit,
    landed: landedId,
    settled,
  } = useRoll(order, roll, clockOffset, () => setTab(rollTab));
  const rolling = lit !== null;
  const landedName = landedId ? activities.find((x) => x.id === landedId)?.name : undefined;
  const landed = landedName ? `Random picked ${landedName} for you both` : "";
  const shownTab: RollTab = rolling ? rollTab : groups.some((g) => g.id === tab) ? tab : "all";
  // #67 P4: a tab with none available: Random shows, but can't be pressed there (the room would refuse it).
  const noneHere = !activities.some(
    (a) => a.available && (shownTab === "all" || a.group === shownTab),
  );
  // #67 P2: Random at the right end of the tabs' row (as #30 first had it), no longer in the panel's corner.
  const randomButton = (cls: string) => (
    <button
      type="button"
      aria-label="Random"
      onClick={() => !rolling && !noneHere && onRandom(shownTab)}
      aria-disabled={rolling || noneHere || undefined}
      // (Dimmed where it can't be pressed: the mockup has no such tab yet, #67 Changes.)
      className={`${cls} ${noneHere ? "opacity-45" : ""}`}
    >
      <Shuffle aria-hidden className="size-4" /> <span>Random</span>
    </button>
  );
  const listRef = useRef<HTMLDivElement>(null);

  const byId = (id: string) => activities.find((a) => a.id === id) ?? activities[0]!;
  // While Random's highlight runs, the panel keeps the pick from before; it changes once the roll lands.
  const [before, setBefore] = useState({ mine, theirs });
  if (settled && (before.mine !== mine || before.theirs !== theirs)) setBefore({ mine, theirs });
  // (Both picks as they were, so the label doesn't say "You both picked" early either: review L1.)
  const shownPicks = settled ? { mine, theirs } : before;
  const a = byId(shownPicks.mine);
  const alone = theirs === null;
  const agree = !alone && shownPicks.mine === shownPicks.theirs;
  const who = partnerName || "your partner";
  const Who = partnerName || "Your partner";
  const groupOf = (id: string) => byId(id).group;
  const list = shownTab === "all" ? activities : activities.filter((x) => x.group === shownTab);

  return (
    <section aria-labelledby="what" className="@container mt-6 w-full">
      <h2 id="what" ref={headingRef} tabIndex={-1} className="sr-only">
        What shall we do?
      </h2>
      {/* #67 P2: the tabs on the left of their own row, Random at its right end (mockup round 11). */}
      <div className="mb-3 flex items-center gap-3">
        <div
          role="tablist"
          aria-label="Kinds of activity"
          className="flex min-w-0 gap-2 overflow-x-auto pb-1"
        >
          {groups.map((g) => {
            const on = shownTab === g.id;
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(g.id)}
                className={`press inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-foreground text-background shadow-none" : "bg-secondary text-secondary-foreground"}`}
              >
                {g.name}
                {g.id !== "all" && (
                  <Dots
                    // (The picks from before while a roll plays: nothing gives the landing away early.)
                    mine={groupOf(shownPicks.mine) === g.id}
                    theirs={!alone && groupOf(shownPicks.theirs!) === g.id}
                    me={myColour}
                    them={partnerColour}
                    size="size-3.5"
                  />
                )}
              </button>
            );
          })}
        </div>
        {random && randomButton(`${button.secondary} ml-auto h-10 shrink-0 px-4 text-sm`)}
      </div>
      <p role="status" aria-label="Random" className="sr-only">
        {landed}
      </p>
      {/* #67 P3: from 1,536 px wide (2xl), with the cards wider than the minimum (68 rem: no name cut short on a wide,
          short laptop), the list takes 2 parts of the width to the panel's 3. */}
      <div className="grid gap-4 sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] sm:gap-6 2xl:@min-[68rem]:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]">
        {/* The list, in the lilac well (the same height as the panel). #65: rows 2.75rem (44 px, still a full tap size) so
            five fit beside the panel and the lobby still fits a 1280 × 800 laptop. */}
        <div
          data-testid="pick-list"
          className="relative flex min-h-0 flex-col rounded-[24px] bg-muted shadow-[inset_0_2px_6px_rgb(0_0_0/0.06)] sm:max-h-[19rem]"
        >
          <div
            ref={listRef}
            role="radiogroup"
            aria-labelledby="what"
            // #67 P3: two columns from 7 pills; from 1,536 px wide, from 5.
            className={`grid min-h-0 flex-1 auto-rows-[2.75rem] grid-cols-1 content-start gap-2.5 overflow-y-auto p-3 ${list.length > 6 ? "sm:grid-cols-2" : list.length > 4 ? "2xl:@min-[68rem]:grid-cols-2" : ""}`}
          >
            {list.map((x, index) => {
              const isMine = !rolling && mine === x.id;
              const isTheirs = !rolling && !alone && theirs === x.id;
              const Icon = x.icon;
              return (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={isMine}
                  data-mine={isMine || undefined}
                  data-theirs={isTheirs || undefined}
                  // One Tab stop for the group (your pick, else the first); arrow keys move between them.
                  tabIndex={
                    x.available && (isMine || (!list.some((y) => y.id === mine) && index === 0))
                      ? 0
                      : -1
                  }
                  onKeyDown={(e) => {
                    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
                    if (step === undefined || rolling) return;
                    e.preventDefault();
                    // To the next one you can pick (Coming soon ones are skipped, #30 P22).
                    for (let i = 1; i < list.length; i++) {
                      const to = (((index + step * i) % list.length) + list.length) % list.length;
                      if (!list[to]!.available) continue;
                      onPick(list[to]!.id);
                      listRef.current
                        ?.querySelectorAll<HTMLButtonElement>('[role="radio"]')
                        [to]?.focus();
                      return;
                    }
                  }}
                  aria-label={`${x.name}${isTheirs ? `, ${Who}'s pick` : ""}${!x.available ? ", coming soon" : ""}`}
                  // Coming soon: shown, not pickable (#30 P22).
                  aria-disabled={rolling || !x.available || undefined}
                  onClick={() => !rolling && x.available && onPick(x.id)}
                  className={`press flex items-center gap-2.5 rounded-full px-4 text-left text-sm font-extrabold focus-visible:ring-2 focus-visible:ring-ring ${lit === x.id ? "roll-on" : ""} shrink pick-pill bg-card outline-none ${!x.available && !isMine && !isTheirs && lit !== x.id ? "text-muted-foreground" : ""}`}
                >
                  {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
                  <span className="min-w-0 flex-1 truncate">{x.name}</span>
                  {!x.available && !isMine && !isTheirs && (
                    <span className="text-[11px] font-bold text-muted-foreground">Soon</span>
                  )}
                  <Dots mine={isMine} theirs={isTheirs} me={myColour} them={partnerColour} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Your pick, always described; then Ready, or Go to their pick. */}
        <div data-testid="pick-panel" className={`relative flex flex-col p-5 ${panel}`}>
          <p className="flex items-center gap-2 text-xs font-extrabold text-muted-foreground">
            <Dots mine theirs={agree} me={myColour} them={partnerColour} size="size-3.5" />
            {agree ? "You both picked" : "You picked"}
          </p>
          <h3 className="mt-1.5 flex items-center gap-2.5 text-xl font-black">
            {a.icon && <a.icon aria-hidden className="size-5" />} {a.name}
          </h3>
          <p className="mt-1.5 line-clamp-2 text-[15px] leading-snug text-muted-foreground">
            {a.line}
          </p>
          <p className="mt-2 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <Users aria-hidden className="size-4" /> The two of you
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock aria-hidden className="size-4" /> {a.time}
            </span>
          </p>
          <div className="mt-auto flex flex-col gap-[11px] pt-4">
            {alone ? (
              <p className="text-sm text-muted-foreground">
                Send your partner the room code to start
              </p>
            ) : (
              <>
                <div className="flex gap-3">
                  <button
                    type="button"
                    disabled={!a.available || rolling}
                    onClick={() => onReady(!ready.me)}
                    className={
                      ready.me
                        ? `${button.secondary} h-14 w-full text-base`
                        : `${button.primary} h-14 w-full text-lg`
                    }
                  >
                    {!a.available ? "Coming soon" : ready.me ? "Not ready" : "Ready"}
                  </button>
                </div>
                <p
                  role="status"
                  aria-label="Ready"
                  className="min-h-5 text-sm text-muted-foreground"
                >
                  {!agree || clash ? (
                    <DifferNote
                      who={Who}
                      what={byId(theirs!).name}
                      selected={ready.partner}
                      clash={clash}
                      onGo={() => onPick(theirs!)}
                    />
                  ) : a.available ? (
                    ready.me ? (
                      `Waiting for ${who}`
                    ) : ready.partner ? (
                      `${Who} selected ${a.name}`
                    ) : (
                      ""
                    )
                  ) : (
                    ""
                  )}
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
