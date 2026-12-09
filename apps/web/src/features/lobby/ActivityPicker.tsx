"use client";

import { ROLL_MS } from "@magnolia/shared";
import { ArrowRight, Clock, Shuffle, Users, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { button, panel } from "@/components/ui/styles";

/** One activity as the lobby shows it. */
export interface PickerActivity {
  id: string;
  name: string;
  /** Two lines at most, so the panel never outgrows the list (#30 P14). */
  line: string;
  time: string;
  available: boolean;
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
        <span className={`${size} rounded-full ring-2 ring-white`} style={{ background: me }} />
      )}
      {theirs && (
        <span className={`${size} rounded-full ring-2 ring-white`} style={{ background: them }} />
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
 * at about ROLL_MS after the roll started. Returns the id lit now (null when not rolling).
 */
function useRoll(order: string[], roll: { activity: string; at: number } | null): string | null {
  const [lit, setLit] = useState<string | null>(null);
  const seen = useRef<number | null>(null);
  useEffect(() => {
    if (!roll || seen.current === roll.at) return;
    seen.current = roll.at;
    const left = ROLL_MS - (Date.now() - roll.at);
    if (left <= 100 || reducedMotion() || order.length === 0) return;
    const target = Math.max(0, order.indexOf(roll.activity));
    const steps = order.length * 2 + target + 1;
    const raw = Array.from({ length: steps }, (_, i) => 45 + 260 * ((i + 1) / steps) ** 3);
    const scale = (left - 80) / raw.reduce((a, b) => a + b, 0);
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    let at = 0;
    raw.forEach((d, i) => {
      at += d * scale;
      timers.push(setTimeout(() => setLit(order[i % order.length]!), at - d * scale));
    });
    timers.push(setTimeout(() => setLit(null), left));
    return () => timers.forEach(clearTimeout);
  }, [roll, order]);
  return lit;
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
  onReady: (ready: boolean) => void;
  roll: { activity: string; at: number } | null;
  onRandom: () => void;
  headingRef?: React.Ref<HTMLHeadingElement>;
}) {
  const [tab, setTab] = useState<(typeof GROUPS)[number]["id"]>("all");
  const tabs = activities.length >= TABS_FROM;
  const random = activities.filter((a) => a.available).length >= RANDOM_FROM;
  const order = useMemo(() => activities.map((a) => a.id), [activities]);
  const lit = useRoll(order, roll);
  const rolling = lit !== null;
  const [landed, setLanded] = useState("");
  const shownTab = rolling || !tabs ? "all" : tab;
  useEffect(() => {
    if (!roll || rolling) return;
    const a = activities.find((x) => x.id === roll.activity);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (a) setLanded(`Random picked ${a.name} for you both`);
  }, [roll, rolling, activities]);

  const byId = (id: string) => activities.find((a) => a.id === id) ?? activities[0]!;
  const a = byId(mine);
  const alone = theirs === null;
  const agree = !alone && mine === theirs;
  const who = partnerName || "your partner";
  const Who = partnerName || "Your partner";
  // "Go to Sam's pick" / "Go to your partner's pick" (mid-sentence).
  const whose = partnerName ? `${partnerName}'s` : "your partner's";
  const groupOf = (id: string) => byId(id).group;
  const list = shownTab === "all" ? activities : activities.filter((x) => x.group === shownTab);

  return (
    <section aria-labelledby="what" className="mt-6 w-full">
      <h2 id="what" ref={headingRef} tabIndex={-1} className="sr-only">
        What shall we do?
      </h2>
      {(tabs || random) && (
        <div className="mb-3 flex items-center gap-3">
          {tabs && (
            <div
              role="tablist"
              aria-label="Kinds of activity"
              className="flex min-w-0 gap-2 overflow-x-auto pb-1"
            >
              {GROUPS.map((g) => {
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
          )}
          {random && (
            <button
              type="button"
              aria-label="Random"
              onClick={onRandom}
              disabled={rolling}
              className={`${button.secondary} ml-auto h-10 shrink-0`}
            >
              <Shuffle aria-hidden className="size-4" />{" "}
              <span className="hidden sm:inline">Random</span>
            </button>
          )}
        </div>
      )}
      <p role="status" aria-label="Random" className="sr-only">
        {landed}
      </p>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] sm:gap-6">
        {/* The list, in the lilac well (the same height as the panel). */}
        <div
          data-testid="pick-list"
          className="relative min-h-0 rounded-[24px] bg-muted shadow-[inset_0_2px_6px_rgb(0_0_0/0.06)] sm:max-h-[19rem]"
        >
          <div
            role="radiogroup"
            aria-labelledby="what"
            className={`grid h-full auto-rows-[3rem] grid-cols-1 content-start gap-2 overflow-y-auto p-3 ${list.length > 4 ? "sm:grid-cols-2" : ""}`}
          >
            {list.map((x) => {
              const isMine = !rolling && mine === x.id;
              const isTheirs = !rolling && !alone && theirs === x.id;
              const both = isMine && isTheirs;
              const Icon = x.icon;
              return (
                <button
                  key={x.id}
                  type="button"
                  role="radio"
                  aria-checked={isMine}
                  aria-label={`${x.name}${isTheirs ? `, ${Who}'s pick` : ""}${!x.available ? ", coming soon" : ""}`}
                  disabled={rolling}
                  onClick={() => onPick(x.id)}
                  className={`press flex items-center gap-2.5 rounded-full px-4 text-left text-sm font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring ${lit === x.id ? "roll-on" : ""} ${both ? "press-primary bg-primary text-primary-foreground" : isMine ? "bg-card shadow-[0_0_0_2px_var(--primary-edge),0_4px_0_var(--edge)]" : "bg-card"} ${!x.available && !isMine && !isTheirs && lit !== x.id ? "opacity-60" : ""}`}
                >
                  {Icon && <Icon aria-hidden className="size-4 shrink-0" />}
                  <span className="min-w-0 flex-1 truncate">{x.name}</span>
                  {!x.available && !isMine && !isTheirs && (
                    <span className="text-[11px] font-bold opacity-70">Soon</span>
                  )}
                  <Dots mine={isMine} theirs={isTheirs} me={myColour} them={partnerColour} />
                </button>
              );
            })}
          </div>
        </div>

        {/* Your pick, always described; then Ready, or Go to their pick. */}
        <div
          key={`${mine}-${agree}`}
          data-testid="pick-panel"
          className={`rise flex flex-col p-5 ${panel}`}
        >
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
          <div className="mt-auto flex flex-col gap-1.5 pt-4">
            {alone ? (
              <p className="text-sm text-muted-foreground">
                Send your partner the link (top right) to start
              </p>
            ) : agree ? (
              <>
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
                <p
                  role="status"
                  aria-label="Ready"
                  className="min-h-5 text-sm text-muted-foreground"
                >
                  {a.available
                    ? ready.me
                      ? `Waiting for ${who}…`
                      : ready.partner
                        ? `${Who} is ready`
                        : ""
                    : ""}
                </p>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onPick(theirs!)}
                  className={`${button.secondary} h-14 w-full text-base`}
                >
                  Go to {whose} pick: {byId(theirs!).name}{" "}
                  <ArrowRight aria-hidden className="size-4" />
                </button>
                <p className="min-h-5 text-sm text-muted-foreground">
                  Pick the same activity to start
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
