"use client";

import { ROLL_MS } from "@magnolia/shared";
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
  group: "make" | "play" | "time";
  icon?: LucideIcon;
}

/** The group tabs appear once there are this many activities (#30 P16). */
export const TABS_FROM = 7;
/** Random appears once this many are available (#30 P17). */
export const RANDOM_FROM = 2;

const GROUPS: Array<{ id: "all" | PickerActivity["group"]; name: string }> = [
  { id: "all", name: "All" },
  { id: "make", name: "Make" },
  { id: "play", name: "Play" },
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
 * own pick. The group tabs and Random only appear once they're useful.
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
  groupNames,
  tabsFrom,
  tabsAt = "row",
  randomBeside = false,
  rollInTab = false,
  wide = false,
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
  roll: { activity: string; at: number } | null;
  /** (The open tab, for the mockup's Random that stays in it.) */
  onRandom: (tab: string) => void;
  /** The room's clock minus this computer's (ms), so the roll plays on the room's time. */
  clockOffset?: number;
  headingRef?: React.Ref<HTMLHeadingElement>;
  /** MOCKUP (exp/cube-count-mockups): other names for the tabs (a group with none in it hides), and tabs from fewer. */
  groupNames?: Partial<Record<PickerActivity["group"], string>>;
  tabsFrom?: number;
  /** MOCKUP: the tabs in a row of their own (as #30) or at the top of the list's box; Random beside them; Random
   * picking from the open tab and staying in it (round 10). */
  tabsAt?: "row" | "well";
  randomBeside?: boolean;
  rollInTab?: boolean;
  /** MOCKUP: the cards as wide as the cameras (round 11), the list getting its share of the room. */
  wide?: boolean;
}) {
  const [tab, setTab] = useState<(typeof GROUPS)[number]["id"]>("all");
  const tabs = activities.length >= (tabsFrom ?? TABS_FROM);
  // (In the order the names come in, "All" first.)
  const groups = groupNames
    ? [
        GROUPS[0]!,
        ...(Object.keys(groupNames) as PickerActivity["group"][])
          .filter((id) => activities.some((a) => a.group === id))
          .map((id) => ({ id, name: groupNames[id]! })),
      ]
    : GROUPS;
  const random = activities.filter((a) => a.available && !a.preview).length >= RANDOM_FROM;
  // #58 P15: Random in the panel's top-right corner (no row of its own: the lobby still fits 1280 × 800).
  const randomButton = (cls: string) => (
    <button
      type="button"
      aria-label="Random"
      onClick={() => !rolling && onRandom(shownTab)}
      aria-disabled={rolling || undefined}
      className={cls}
    >
      <Shuffle aria-hidden className="size-4" /> <span>Random</span>
    </button>
  );
  // (MOCKUP rollInTab: the roll runs through the open tab's list, and the tab stays open.)
  const order = useMemo(
    () =>
      activities
        .filter((a) => !rollInTab || !tabs || tab === "all" || a.group === tab)
        .map((a) => a.id),
    [activities, rollInTab, tabs, tab],
  );
  // A roll brings both screens to All (and you stay there once it lands).
  const {
    lit,
    landed: landedId,
    settled,
  } = useRoll(order, roll, clockOffset, () => {
    if (!rollInTab) setTab("all");
  });
  const rolling = lit !== null;
  const landedName = landedId ? activities.find((x) => x.id === landedId)?.name : undefined;
  const landed = landedName ? `Random picked ${landedName} for you both` : "";
  const shownTab = (rolling && !rollInTab) || !tabs ? "all" : tab;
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

  const tabList = (small: boolean) => (
    <div
      role="tablist"
      aria-label="Kinds of activity"
      className={`flex min-w-0 gap-2 overflow-x-auto ${small ? "px-3 pt-3 pb-0.5" : "pb-1"}`}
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
            className={`press inline-flex ${small ? "h-9 px-3.5" : "h-10 px-4"} shrink-0 items-center gap-2 rounded-full text-sm font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-foreground text-background shadow-none" : "bg-secondary text-secondary-foreground"}`}
          >
            {g.name}
            {g.id !== "all" && (
              <Dots
                mine={groupOf(mine) === g.id}
                theirs={!alone && groupOf(theirs!) === g.id}
                me={myColour}
                them={partnerColour}
                size="size-3.5"
              />
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <section aria-labelledby="what" className="mt-6 w-full">
      <h2 id="what" ref={headingRef} tabIndex={-1} className="sr-only">
        What shall we do?
      </h2>
      {tabs && tabsAt === "row" && (
        <div className="mb-3 flex items-center gap-3">
          {tabList(false)}
          {random &&
            randomBeside &&
            randomButton(`${button.secondary} ml-auto h-10 shrink-0 px-4 text-sm`)}
        </div>
      )}
      <p role="status" aria-label="Random" className="sr-only">
        {landed}
      </p>
      <div
        className={`grid gap-4 sm:gap-6 ${wide ? "sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] 2xl:grid-cols-[minmax(18rem,2fr)_minmax(0,3fr)]" : "sm:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]"}`}
      >
        {/* The list, in the lilac well (the same height as the panel). #65: rows 2.75rem (44 px, still a full tap size) so
            five fit beside the panel and the lobby still fits a 1280 × 800 laptop. */}
        <div
          data-testid="pick-list"
          className="relative flex min-h-0 flex-col rounded-[24px] bg-muted shadow-[inset_0_2px_6px_rgb(0_0_0/0.06)] sm:max-h-[19rem]"
        >
          {tabs && tabsAt === "well" && tabList(true)}
          <div
            ref={listRef}
            role="radiogroup"
            aria-labelledby="what"
            className={`grid min-h-0 flex-1 auto-rows-[2.75rem] grid-cols-1 content-start gap-2.5 overflow-y-auto p-3 ${list.length > 6 ? "sm:grid-cols-2" : wide && list.length > 4 ? "2xl:grid-cols-2" : ""}`}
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
          {random &&
            !(randomBeside && tabs && tabsAt === "row") &&
            randomButton(`${button.secondary} absolute top-4 right-4 h-9 px-4 text-sm`)}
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
