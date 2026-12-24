"use client";

import { Camera, CameraOff, Mic, MicOff, Moon, Sun, Sunrise, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { button } from "@/components/ui/styles";
import type { Role } from "@magnolia/shared";
import type { CallState } from "./call";
import type { CallController } from "./call";
import { MEDIA_PROBLEM_MESSAGES } from "./media";
import type { SizeLabelText } from "./quality";
import { BARS_SAID, signalNote, type Bars, type Placed } from "./signal";
import { TagMenu, type TagMenuProps } from "./TagMenu";

type Accent = "pink" | "blue";
/** A person's colour (#20 P15): the halo, the tag's dot, the camera-off outline. */
export interface Palette {
  colour: string;
  ink: string;
  tint: string;
}

/** How a tile is shaped inside the shoot's photo frame (#17 P4): it fills its half, the picture cut to it. */
export interface TileShape {
  fill: true;
}

/** Until a person's colour is known: neutral (never someone else's colour). */
const NO_COLOR = "var(--muted-foreground)";
const ACCENT_COLOUR: Record<Accent, string> = {
  pink: "var(--color-pink)",
  blue: "var(--color-blue)",
};

/** The time of day a local time falls in (its icon): morning 05–11, day 12–17, evening 18–04. */
export type DayPart = "morning" | "day" | "evening";

/**
 * Someone's local time (#30 P11) from their UTC offset in minutes and the clock (each browser runs its own: no
 * ticking messages). 24-hour, "21:40".
 */
export function localTime(offset: number, now: number): { text: string; part: DayPart } {
  const minutes = (((Math.floor(now / 60_000) + offset) % 1440) + 1440) % 1440;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const part: DayPart = h >= 5 && h < 12 ? "morning" : h >= 12 && h < 18 ? "day" : "evening";
  return { text: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`, part };
}

/** The clock, a tick every 15 s (enough for a minute display). */
function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

const PART_ICON = { morning: Sunrise, day: Sun, evening: Moon } as const;

/** The local time on a video (#30 P11): its top-right corner, laptops only (P12: not on phones). */
function TimePill({ offset, whose }: { offset: number; whose: string }) {
  const now = useNow(true);
  const t = localTime(offset, now);
  const Icon = PART_ICON[t.part];
  return (
    <span
      title={`${whose} local time`}
      className="absolute top-2.5 right-2.5 z-10 hidden h-9 items-center gap-1.5 rounded-full bg-black/60 px-3 text-xs font-bold text-white tabular-nums backdrop-blur-md sm:inline-flex"
    >
      <Icon aria-hidden className="size-3.5 opacity-80" />
      <span className="sr-only">{whose} local time, </span>
      {t.text}
    </span>
  );
}

/**
 * Camera off (#30 P8b): the person's outline in a soft tint of their colour, with a small badge. (Your own has no
 * badge, #36 P7: your camera button already says it.)
 */
function CameraOffPicture({
  colour,
  label,
  badge = true,
}: {
  colour: string;
  label: string;
  badge?: boolean;
}) {
  return (
    <div
      role="img"
      aria-label={label}
      className="absolute inset-0"
      style={{ background: `color-mix(in oklch, ${colour} 14%, var(--muted))` }}
    >
      <svg
        aria-hidden
        viewBox="0 0 160 90"
        className="absolute inset-0 h-full w-full"
        preserveAspectRatio="xMidYMax slice"
      >
        <circle cx="80" cy="44" r="17" fill={`color-mix(in oklch, ${colour} 30%, var(--muted))`} />
        <path
          d="M40 92 C 44 70, 60 62, 80 62 C 100 62, 116 70, 120 92 Z"
          fill={`color-mix(in oklch, ${colour} 30%, var(--muted))`}
        />
      </svg>
      {badge && (
        <span
          data-camera-off-chip=""
          className="absolute top-2.5 left-2.5 inline-flex h-7 items-center gap-1.5 rounded-full bg-on-video px-2.5 text-xs font-bold text-on-video-foreground sm:h-9 sm:px-3 sm:text-sm"
        >
          <CameraOff aria-hidden className="size-3.5 sm:size-4" /> Camera off
        </span>
      )}
    </div>
  );
}

/** A tile in the booth: a video (if any) with a name tag, and an optional message on top. */
function Tile({
  accent,
  color,
  palette,
  label,
  muted,
  dashed,
  speaking = false,
  role,
  testId,
  menu,
  menuControls,
  offset,
  whose,
  fill = false,
  buttons,
  onHold,
  tagExtra,
  cornerNote,
  topNote,
  sizeLabel,
  children,
}: {
  /** After the name in the tag: your partner's signal bars (#36 P10). */
  tagExtra?: ReactNode;
  /** Above the tag (the bars' note, #36 P11): outside it, since the tag cuts off what doesn't fit. */
  cornerNote?: ReactNode;
  /** At the top of the tile (the bars' note on the Shoot step: clear of the countdown, #36 P11). */
  topNote?: ReactNode;
  /** "1080p" / "720p" for 3 s when your partner's picture steps (#38 P6); gives way to a top note. */
  sizeLabel?: SizeLabelText | null;
  /** Fill the box it's in (the photo's shape, #17 P4) instead of the usual 4:3. */
  fill?: boolean;
  accent: Accent;
  /** The person's colour (any CSS colour). */
  color: string;
  /** Their chosen colour (#20): overrides `accent` and `color`. */
  palette?: Palette;
  label: string;
  /** Show a "muted" icon next to the name. */
  muted?: boolean;
  dashed?: boolean;
  /** The halo turns full colour and pulses while sound is coming through (#30 P8). */
  speaking?: boolean;
  /** Whose seat this is: the host is always on the left, the guest on the right (on both screens). */
  role?: Role;
  testId?: string;
  /** Your own tile, in the lobby: the tag opens your menu (#30 P9, P10). */
  menu?: TagMenuProps;
  /** Mic and camera inside the menu (phones, P12). */
  menuControls?: ReactNode;
  /** This person's local time (#30 P11), or null/undefined: none shown. */
  offset?: number | null;
  /** "Sam's" / "Your", for the time's label. */
  whose?: string;
  /** At the bottom right: your camera and mic buttons (laptops only, P12). */
  buttons?: ReactNode;
  /** Press and hold (touch) your own video: your menu (P12). */
  onHold?: boolean;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tagClass =
    "inline-flex h-7 min-w-0 items-center gap-1.5 truncate rounded-full bg-on-video px-2.5 text-xs font-extrabold whitespace-nowrap text-on-video-foreground sm:h-9 sm:gap-2 sm:px-3.5 sm:text-sm";
  const personColour = palette?.colour ?? (color === NO_COLOR ? ACCENT_COLOUR[accent] : color);
  const tagBody = (
    <>
      <span
        aria-hidden
        className="size-2.5 shrink-0 rounded-full"
        style={{ background: dashed ? "var(--muted-foreground)" : "var(--person-color)" }}
      />
      <span className="truncate">{label}</span>
      {muted && <MicOff aria-label="muted" className="size-3.5 shrink-0 text-destructive" />}
      {/* (Your own tag in the lobby is a button: the bars, a button too, go beside it instead; found in #38.) */}
      {!menu && tagExtra}
    </>
  );
  const holdable = !!menu && onHold;
  const tile = (
    <div
      data-testid={testId}
      data-role={role}
      data-speaking={String(speaking)}
      style={{ "--person-color": personColour } as CSSProperties}
      className={`@container relative grid ${fill ? "h-full w-full" : "aspect-[4/3]"} place-items-center rounded-[22px] select-none ${dashed ? "border-2 border-dashed border-edge bg-muted" : speaking ? "talk-halo" : "halo"}`}
      onContextMenu={holdable ? (e) => (e.preventDefault(), setOpen(true)) : undefined}
      onPointerDown={
        holdable
          ? (e) => {
              if (e.pointerType !== "mouse") hold.current = setTimeout(() => setOpen(true), 500);
            }
          : undefined
      }
      onPointerUp={() => hold.current && clearTimeout(hold.current)}
      onPointerLeave={() => hold.current && clearTimeout(hold.current)}
      // A touch that turns into a scroll is cancelled, not lifted: no menu then (review).
      onPointerCancel={() => hold.current && clearTimeout(hold.current)}
    >
      {/* The picture is cut to the tile's rounded shape. */}
      <div className="absolute inset-0 grid place-items-center overflow-hidden rounded-[20px]">
        {children}
      </div>
      {typeof offset === "number" && whose && <TimePill offset={offset} whose={whose} />}
      {sizeLabel && !topNote && (
        <span
          data-testid="size-label"
          className="absolute top-2.5 left-2.5 z-10 inline-flex h-7 items-center rounded-full bg-black/60 px-2.5 text-xs font-bold text-white tabular-nums backdrop-blur-md sm:h-9 sm:px-3"
        >
          {sizeLabel}
        </span>
      )}
      {topNote && (
        <div
          data-testid="tile-top-note"
          className="absolute top-2.5 left-2.5 z-20 max-w-[calc(100%-1.25rem)]"
        >
          {topNote}
        </div>
      )}
      <div
        data-testid="tile-corner"
        // (Never under your mic and camera buttons: the tag shortens instead.)
        className={`absolute bottom-2 left-2 z-10 flex max-w-[calc(100%-1rem)] items-center gap-1 sm:bottom-2.5 sm:left-2.5 ${buttons ? "@min-[16rem]:max-w-[calc(100%-6.5rem)]" : ""}`}
      >
        {cornerNote}
        {menu ? (
          <TagMenu
            menu={menu}
            label={label}
            muted={muted}
            tagClass={tagClass}
            open={open}
            onOpenChange={setOpen}
            phoneControls={menuControls}
          >
            {tagBody}
          </TagMenu>
        ) : null}
        {menu && tagExtra ? (
          <span className="inline-flex h-7 shrink-0 items-center rounded-full bg-on-video px-2 sm:h-9 sm:px-2.5">
            {tagExtra}
          </span>
        ) : null}
        {menu ? null : (
          <span data-name-tag="" className={tagClass}>
            {tagBody}
          </span>
        )}
      </div>
      {buttons && (
        <div
          data-testid="tile-buttons"
          // Past the lobby, on phones too, at the tile's top right (#42 P3, option A); in the lobby, phones have them
          // in your tag's menu.
          className={`absolute right-2.5 bottom-2.5 z-10 gap-1.5 ${menu ? "hidden sm:flex" : "flex max-sm:top-2 max-sm:right-2 max-sm:bottom-auto"}`}
        >
          {buttons}
        </div>
      )}
    </div>
  );
  return tile;
}
/**
 * A <video> showing a live stream, mirrored like a mirror. Every video is (yours and your partner's), and the
 * host is always on the left, so both screens show exactly the same picture: what the photo strip will be.
 * Your own is muted (no echo).
 */
function Video({
  stream,
  self,
  hidden,
  quiet = false,
  testId,
}: {
  stream: MediaStream;
  self?: boolean;
  /** Plays without sound for now (#65 P11). */
  quiet?: boolean;
  /** Keep playing (for sound) but don't show the picture (their camera is off). */
  hidden?: boolean;
  testId: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [needsTap, setNeedsTap] = useState(false);

  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    video.srcObject = stream;
    // Browsers may block sound until the page has been clicked; offer a tap if so.
    video.play().then(
      () => setNeedsTap(false),
      // Only "sound blocked until you click" needs a tap; other errors (e.g. "interrupted" while the video is
      // still starting) sort themselves out, since the video autoplays when ready.
      (error: unknown) =>
        setNeedsTap(!self && error instanceof DOMException && error.name === "NotAllowedError"),
    );
  }, [stream, self]);

  return (
    <>
      <video
        ref={ref}
        data-testid={testId}
        autoPlay
        playsInline
        muted={self || quiet}
        className={`absolute inset-0 size-full object-cover -scale-x-100 ${hidden ? "invisible" : ""}`}
      />
      {needsTap && (
        <button
          type="button"
          className={`${button.secondary} relative z-10`}
          onClick={() => {
            void ref.current?.play().then(() => setNeedsTap(false));
          }}
        >
          <Volume2 aria-hidden className="size-4" /> Tap to hear
        </button>
      )}
    </>
  );
}

/** The camera and mic buttons on your tile (laptops): 36 px, like the tag (#30). */
const ICON_BUTTON =
  "tag-lift grid size-9 shrink-0 place-items-center rounded-full bg-black/60 text-white backdrop-blur-md transition active:brightness-75 outline-none focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50 aria-pressed:bg-black/40";
const OFF_BUTTON = "bg-white! text-destructive!";
/** The same in the tag menu on phones (#30 P12). */
const MENU_BUTTON =
  "inline-flex h-10 items-center justify-center gap-2 rounded-full bg-secondary text-sm font-bold text-secondary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";

/** Mute / Unmute, next to your camera button (only once your camera is on, and only if you have a mic). */
function MicButton({
  call,
  controller,
  inMenu = false,
}: {
  call: CallState;
  controller: CallController | null;
  inMenu?: boolean;
}) {
  if (!call.local || !call.hasMic) return null;
  const name = call.mic ? "Mute" : "Unmute";
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      aria-pressed={call.mic}
      disabled={!controller}
      onClick={() => controller?.setMic(!call.mic)}
      data-testid={inMenu ? "menu-mic-toggle" : "mic-toggle"}
      className={inMenu ? MENU_BUTTON : `${ICON_BUTTON} ${call.mic ? "" : OFF_BUTTON}`}
    >
      {call.mic ? (
        <Mic aria-hidden className="size-4" />
      ) : (
        <MicOff aria-hidden className="size-4 text-destructive" />
      )}
      {inMenu && (call.mic ? "Mic on" : "Mic off")}
    </button>
  );
}

/**
 * Your camera button (#17): before your camera is first on, it only shows that it's off (Turn on camera is the big
 * button in the middle: nothing happens before that click, #13 P1); then it turns your camera off and on.
 */
function CameraButton({
  call,
  controller,
  inMenu = false,
}: {
  call: CallState;
  controller: CallController | null;
  inMenu?: boolean;
}) {
  if (!call.local) {
    if (inMenu) return null;
    return (
      <span aria-hidden title="Your camera is off" className={`${ICON_BUTTON} ${OFF_BUTTON}`}>
        <CameraOff className="size-4" />
      </span>
    );
  }
  const name = call.camera ? "Turn camera off" : "Turn camera on";
  return (
    <button
      type="button"
      aria-label={name}
      title={name}
      aria-pressed={call.camera}
      disabled={call.starting || !controller}
      onClick={() => controller?.setCamera(!call.camera)}
      data-testid={inMenu ? "menu-camera-toggle" : "camera-toggle"}
      className={inMenu ? MENU_BUTTON : `${ICON_BUTTON} ${call.camera ? "" : OFF_BUTTON}`}
    >
      {call.camera ? (
        <Camera aria-hidden className="size-4" />
      ) : (
        <CameraOff aria-hidden className="size-4 text-destructive" />
      )}
      {inMenu && (call.camera ? "Camera on" : "Camera off")}
    </button>
  );
}

function Message({ children }: { children: ReactNode }) {
  return (
    <div className="relative z-20 flex max-w-[90%] flex-col items-center gap-1.5 text-center sm:gap-2">
      {children}
    </div>
  );
}

/** A quiet line on a video ("Connecting video…"). */
const NOTE =
  "rounded-2xl bg-on-video px-2.5 py-1 text-xs leading-snug font-bold text-on-video-foreground sm:px-3 sm:py-1.5 sm:text-sm";
/** A button on a small (phone) tile: compact there. */
const ON_TILE = "max-sm:px-3 max-sm:py-1.5 max-sm:text-xs";

export function SelfTile({
  call,
  controller,
  accent,
  color = NO_COLOR,
  palette,
  label,
  speaking = false,
  role,
  menu,
  offset,
  fill,
  signal = null,
  step = "lobby",
  shooting = false,
}: {
  /** A shoot is running (#42 P2): your camera stays on until it stops, so its button is hidden. */
  shooting?: boolean;
  /** Signal bars on your tile, when it's your connection (or not known yet; #36 P10). */
  signal?: Placed | null;
  /** Where you are (#36 P11: the note's wording, and whether it opens by itself). */
  step?: Step;
  /** See TileShape: shown in the photo's shape (#17). */
  fill?: boolean;
  call: CallState;
  controller: CallController | null;
  accent: Accent;
  /** Your colour (see Tile). */
  color?: string;
  palette?: Palette;
  label: string;
  /** Your mic is picking you up right now. */
  speaking?: boolean;
  /** Your seat (see Tile). */
  role?: Role;
  /** In the lobby (#30 P9, P10): your tag opens your menu (name, colour, local time). */
  menu?: TagMenuProps;
  /** Your local time (#30 P11), or null: not shown. */
  offset?: number | null;
}) {
  const colour = palette?.colour ?? (color === NO_COLOR ? ACCENT_COLOUR[accent] : color);
  const barsUi = useBarsUi(signal, label, step);
  return (
    <Tile
      {...barsUi}
      accent={accent}
      color={color}
      palette={palette}
      label={label}
      // (#36 P7: no muted icon on your own tag; your mic button says it.)
      speaking={speaking && !!call.local}
      role={role}
      testId="self-tile"
      menu={menu}
      onHold
      menuControls={
        call.local ? (
          <>
            <MicButton call={call} controller={controller} inMenu />
            {!(shooting && call.camera) && (
              <CameraButton call={call} controller={controller} inMenu />
            )}
          </>
        ) : undefined
      }
      offset={offset}
      whose="Your"
      fill={fill}
      buttons={
        // 🎙 📷 (#20 P7; #30: the colour is in your tag menu now).
        <>
          <MicButton call={call} controller={controller} />
          {/* (Hidden only while it's on: a camera that's off mid-shoot can always be turned back on.) */}
          {!(shooting && call.camera) && <CameraButton call={call} controller={controller} />}
        </>
      }
    >
      {call.local ? (
        <>
          <Video stream={call.local} self hidden={!call.camera} testId="self-video" />
          {!call.camera && (
            <CameraOffPicture colour={colour} label="Your camera is off" badge={false} />
          )}
        </>
      ) : (
        <Message>
          {call.notice === "new-person" && (
            <p role="alert" className={`${NOTE} text-xs text-on-video-alert`}>
              Someone new took your partner&apos;s seat, so your camera turned off. Turn it on again
              if it&apos;s them.
            </p>
          )}
          {call.problem && (
            <p role="alert" className={`${NOTE} text-xs text-on-video-alert`}>
              {MEDIA_PROBLEM_MESSAGES[call.problem]}
            </p>
          )}
          {/* The first time, a big button so it's obvious (then the icon in the corner is the toggle). */}
          <button
            type="button"
            className={`${button.primary} ${ON_TILE}`}
            disabled={call.starting || !controller}
            onClick={() => void controller?.turnOnCamera()}
          >
            <Camera aria-hidden className="size-4" />
            {call.starting ? "Starting…" : call.problem ? "Try again" : "Turn on camera"}
          </button>
        </Message>
      )}
    </Tile>
  );
}

export function PartnerTile({
  call,
  controller,
  accent,
  color = NO_COLOR,
  palette,
  leftMessage,
  partnerName,
  present,
  speaking = false,
  role,
  offset,
  fill,
  step = "lobby",
  signal = null,
  sizeLabel = null,
  silenced = false,
}: {
  /** Dialed In (#65 P11): their voice not played (the video still is), from the 3-2-1 until the reveal. */
  silenced?: boolean;
  /** Signal bars on their tile, when it's their connection (or not known yet; #36 P10). */
  signal?: Placed | null;
  /** "1080p" / "720p" for 3 s when their picture steps (#38 P6). */
  sizeLabel?: SizeLabelText | null;
  /** Where you are (#36 P11): the signal note says photos aren't affected in the photobooth, and opens on Shoot. */
  step?: Step;
  /** See TileShape: shown in the photo's shape (#17). */
  fill?: boolean;
  call: CallState;
  controller: CallController | null;
  accent: Accent;
  /** Your partner's colour (see Tile). */
  color?: string;
  palette?: Palette;
  /** Shown while they're away mid-activity (#20 P9): "Sam left. They can rejoin with the code." */
  leftMessage?: string;
  partnerName: string | null;
  present: boolean;
  /** Sound from your partner is arriving right now. */
  speaking?: boolean;
  /** Their seat (see Tile). */
  role?: Role;
  /** Their local time (#30 P11), or null: they hide it. */
  offset?: number | null;
}) {
  // The name tag says "Waiting…" until they join, then their name.
  const label = present ? partnerName || "Partner" : "Waiting…";
  const theirCameraOn = call.partnerMedia?.camera ?? false;
  const barsUi = useBarsUi(
    present && theirCameraOn ? signal : null,
    partnerName || "Your partner",
    step,
  );
  if (!present) {
    return (
      <Tile
        accent={accent}
        color={color}
        palette={palette}
        label={label}
        dashed
        role={role}
        testId="partner-tile"
        fill={fill}
      >
        <Message>
          <span className="text-sm font-bold text-muted-foreground">
            {leftMessage ?? "Waiting for your partner…"}
          </span>
        </Message>
      </Tile>
    );
  }
  const who = partnerName || "Your partner";
  const colour = palette?.colour ?? (color === NO_COLOR ? ACCENT_COLOUR[accent] : color);
  return (
    <Tile
      accent={accent}
      color={color}
      palette={palette}
      label={label}
      muted={!!call.partnerMedia && call.partnerMedia.hasMic !== false && !call.partnerMedia.mic}
      speaking={speaking}
      role={role}
      testId="partner-tile"
      offset={offset}
      whose={`${who}'s`}
      fill={fill}
      sizeLabel={sizeLabel}
      {...barsUi}
    >
      {call.remote && (
        <Video
          stream={call.remote}
          hidden={!theirCameraOn}
          quiet={silenced}
          testId="partner-video"
        />
      )}
      {call.link === "failed" ? (
        <Message>
          <p role="alert" className={`${NOTE} text-xs text-on-video-alert`}>
            Couldn&apos;t connect video. Some networks (offices, schools, etc.) block it. Please try
            on another network.
          </p>
          <button
            type="button"
            className={`${button.secondary} ${ON_TILE}`}
            onClick={() => controller?.retry()}
          >
            Try again
          </button>
        </Message>
      ) : !call.local && call.partnerMedia ? (
        // They've turned their camera on; you'll see them once you turn yours on (nothing connects before your click).
        <Message>
          <span className={NOTE}>Turn on your camera to see {partnerName || "your partner"}</span>
        </Message>
      ) : !theirCameraOn ? (
        <CameraOffPicture colour={colour} label={`${who}'s camera is off`} />
      ) : !call.remote || call.link === "connecting" ? (
        <Message>
          <span role="status" className={NOTE}>
            Connecting video…
          </span>
        </Message>
      ) : null}
    </Tile>
  );
}

type Step =
  | "lobby"
  | "layout"
  | "shoot"
  | "pick"
  | "style"
  | "done"
  | "colour-match"
  | "suit-yourself"
  | "dialed-in"
  | "stacked"
  | "draw";

/**
 * The bars and their note for one tile (#36 P10, P11): the bars in the tag; the note above the tag on hover or
 * tap, or by itself once on Shoot (then at the top of the tile, clear of the countdown).
 */
function useBarsUi(signal: Placed | null, who: string, step: Step) {
  const bars = signal?.bars ?? null;
  const note = signalNote(who, step, bars ?? 1, signal?.whose ?? "partner");
  const autoOpen = useAutoOpenOnce(bars !== null && note.autoOpen);
  const [hovered, setHovered] = useState(false);
  const [tapped, setTapped] = useState(false);
  useEffect(() => {
    // (Once the bars go, a tap's note goes with them: it doesn't pop up by itself next time.)
    if (bars !== null) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTapped(false);
    setHovered(false); // (they vanished under the mouse: no mouseleave came; #36 review)
  }, [bars]);
  const open = bars !== null && (hovered || tapped || autoOpen);
  // (At most the tile's width less its margins, 100cqw being the tile's: on a phone's narrow tile it wraps instead of
  // running off the screen; seen on CI in #84.)
  const bubble = (
    <span
      role="status"
      className="block w-max max-w-[min(14rem,calc(100cqw-1.25rem))] rounded-xl bg-popover px-3 py-1.5 text-xs font-bold text-popover-foreground shadow-lg"
    >
      {note.text}
    </span>
  );
  const name = signal?.whose === "you" ? "Your" : signal?.whose === "unknown" ? "The" : `${who}'s`;
  return {
    tagExtra:
      bars !== null ? (
        <SignalBars
          bars={bars}
          name={name}
          open={open}
          onHover={setHovered}
          onTap={() => setTapped((t) => !t)}
        />
      ) : null,
    cornerNote:
      open && step !== "shoot" ? (
        <span className="absolute bottom-full left-0 mb-2">{bubble}</span>
      ) : null,
    topNote: open && step === "shoot" ? bubble : null,
  };
}

/** True for 4 s the first time `when` turns true (the note opening by itself on Shoot, P11); never again. */
function useAutoOpenOnce(when: boolean): boolean {
  const done = useRef(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!when || done.current) return;
    const since = Date.now();
    setOpen(true);
    const t = setTimeout(() => {
      done.current = true;
      setOpen(false);
    }, 4_000);
    // (Gone early, e.g. the picture recovered: closed too, never stuck open; #36 review.) It counts as shown unless
    // it was stopped straight away: React's strict mode (the development server) starts every effect, stops it and
    // starts it again at once, which must not use up the "once" (found while previewing #38).
    return () => {
      clearTimeout(t);
      if (Date.now() - since > 50) done.current = true;
      setOpen(false);
    };
  }, [when]);
  return open;
}

const BAR_COLOUR: Record<Bars, string> = {
  1: "var(--signal-weak)",
  2: "var(--signal-fair)",
  3: "var(--signal-good)",
};

/**
 * Signal bars in your partner's tag (#36 P10): red 1, yellow 2, green 3, the number saying it too. Hover or tap:
 * the note (P11), drawn by the tile above the tag.
 */
function SignalBars({
  bars,
  name,
  open,
  onHover,
  onTap,
}: {
  bars: Bars;
  /** "Your", "Sienna's" or "The". */
  name: string;
  open: boolean;
  onHover: (on: boolean) => void;
  onTap: () => void;
}) {
  return (
    <button
      type="button"
      data-bars={bars}
      aria-label={`${name} connection: ${BARS_SAID[bars]}`}
      aria-expanded={open}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      onClick={onTap}
      className="inline-flex h-4 shrink-0 items-end gap-[2px] rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          aria-hidden
          className="w-[3px] rounded-sm"
          style={{
            height: 4 + i * 3,
            background: i <= bars ? BAR_COLOUR[bars] : "rgb(0 0 0 / 0.18)",
          }}
        />
      ))}
    </button>
  );
}
