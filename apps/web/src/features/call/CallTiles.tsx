"use client";

import { Camera, CameraOff, Mic, MicOff, Pencil, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { button } from "@/components/ui/styles";
import { MAX_NAME_LENGTH, type Role } from "@magnolia/shared";
import type { CallState } from "./call";
import { ColourBrush, type ColourPickerProps } from "./ColourPicker";
import type { CallController } from "./call";
import { MEDIA_PROBLEM_MESSAGES } from "./media";

type Accent = "pink" | "blue";
/** A person's colour (#20 P15): the outline and glow, and the tag's pale tint with the darker ink for its text. */
export interface Palette {
  colour: string;
  ink: string;
  tint: string;
}

/** How a tile is shaped inside the shoot's photo frame (#17 P4): it fills its half, the picture cut to it. */
export interface TileShape {
  fill: true;
}

/** Until a person's colour is known: neutral ink (never someone else's colour). */
const NO_COLOR = "var(--color-ink)";

const TAG: Record<Accent, string> = {
  pink: "bg-pink-tint text-pink-ink",
  blue: "bg-blue-tint text-blue-ink",
};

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
  rename,
  fill = false,
  buttons,
  children,
}: {
  /** Fill the box it's in (the photo's shape, #17 P4) instead of the usual 4:3. */
  fill?: boolean;
  accent: Accent;
  /** The person's colour (any CSS colour): the tile's border and speaking glow. */
  color: string;
  /** Their chosen colour (#20): overrides `accent` and `color`. */
  palette?: Palette;
  label: string;
  /** Show a "muted" icon next to the name. */
  muted?: boolean;
  dashed?: boolean;
  /** Glows while sound is coming through (like Discord's speaking ring). */
  speaking?: boolean;
  /** Whose seat this is: the host is always on the left, the guest on the right (on both screens). */
  role?: Role;
  testId?: string;
  /** Your own tile: the tag is a button that edits your name (P1, #15). */
  rename?: { name: string; onSave: (name: string) => void };
  /** At the bottom right: your camera and mic buttons (#17). */
  buttons?: ReactNode;
  children?: ReactNode;
}) {
  // The name tag and the camera / mic buttons are all one height (h-6, 24 px: still easy to tap).
  const tagClass = `flex h-6 min-w-0 items-center gap-1 truncate rounded-sm border border-ink px-2 text-xs font-semibold ${palette ? "" : TAG[accent]}`;
  const tagStyle: CSSProperties | undefined = palette
    ? { backgroundColor: palette.tint, color: palette.ink }
    : undefined;
  return (
    <div
      data-testid={testId}
      data-role={role}
      data-speaking={String(speaking)}
      style={{ "--person-color": palette?.colour ?? color } as CSSProperties}
      className={`relative grid ${fill ? "h-full w-full" : "aspect-[4/3]"} place-items-center rounded-md border-2 border-[var(--person-color)] bg-paper/80 transition-shadow duration-150 ${dashed ? "border-dashed" : ""} ${speaking ? "shadow-[0_0_0_4px_var(--person-color),0_0_18px_4px_var(--person-color)]" : ""}`}
    >
      {/* The picture is cut to the tile's rounded shape; the colour panel (#20) can reach outside it. */}
      <div className="absolute inset-0 grid place-items-center overflow-hidden rounded-[4px]">
        {children}
      </div>
      <div
        data-testid="tile-corner"
        className="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1"
      >
        {rename ? (
          <NameTag className={tagClass} style={tagStyle} label={label} muted={muted} {...rename} />
        ) : (
          <span data-name-tag="" className={tagClass} style={tagStyle}>
            {muted && <MicOff aria-label="muted" className="size-3" />}
            {label}
          </span>
        )}
      </div>
      {buttons && (
        <div data-testid="tile-buttons" className="absolute right-2 bottom-2 flex gap-1">
          {buttons}
        </div>
      )}
    </div>
  );
}

/**
 * Your own name tag, which is also how you change your name: click (or Enter/Space) to edit in place, with your
 * name selected. Enter or clicking away saves; Esc cancels. Enter and Esc put focus back on the tag; clicking
 * away leaves it where you clicked.
 */
function NameTag({
  className,
  style,
  label,
  muted,
  name,
  onSave,
}: {
  className: string;
  style?: CSSProperties;
  label: string;
  muted?: boolean;
  name: string;
  onSave: (name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const tag = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const finished = useRef(false);
  const refocus = useRef(false);
  // If the screen changes under you while you type (your partner arrives, sides swap), this tag is rebuilt: what
  // you typed is saved, as if you'd clicked away.
  const unsaved = useRef<{ draft: string; onSave: (name: string) => void } | null>(null);
  useEffect(() => {
    unsaved.current = editing && !finished.current ? { draft, onSave } : null;
  });
  useEffect(
    () => () => {
      const left = unsaved.current;
      if (left) left.onSave(left.draft);
    },
    [],
  );
  useEffect(() => {
    if (editing) {
      box.current?.focus();
      box.current?.select();
    } else if (refocus.current) {
      refocus.current = false;
      tag.current?.focus();
    }
  }, [editing]);
  // Saves (or not) exactly once, however editing ends (Enter, Esc, or the box losing focus).
  const finish = (save: boolean, focusTag: boolean) => {
    if (finished.current) return;
    finished.current = true;
    if (save) onSave(draft);
    refocus.current = focusTag;
    setEditing(false);
  };

  if (editing) {
    return (
      <input
        data-name-tag=""
        ref={box}
        aria-label="Your name"
        className={`${className} w-40 bg-paper font-semibold text-ink outline-none focus-visible:outline-2 focus-visible:outline-blue`}
        style={style ? { ...style, backgroundColor: undefined } : undefined}
        value={draft}
        autoComplete="nickname"
        placeholder="Your name"
        // At most 24 characters, an emoji counting as one (the box's own maxLength would count emoji as two).
        onChange={(event) =>
          setDraft(Array.from(event.target.value).slice(0, MAX_NAME_LENGTH).join(""))
        }
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            finish(true, true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            finish(false, true);
          }
        }}
        onBlur={() => finish(true, false)}
      />
    );
  }
  return (
    <button
      ref={tag}
      data-name-tag=""
      type="button"
      aria-label={`${label}${muted ? ", muted" : ""}, edit your name`}
      className={`${className} group cursor-pointer hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue`}
      style={style}
      onClick={() => {
        setDraft(name);
        finished.current = false;
        setEditing(true);
      }}
    >
      {muted && <MicOff aria-hidden className="size-3" />}
      {label}
      {/* Takes no room at rest (the tag fits the name); slides open on hover or keyboard focus. */}
      <Pencil
        aria-hidden
        className="-ml-1 h-3 w-0 shrink-0 opacity-0 transition-all duration-150 group-hover:ml-0 group-hover:w-3 group-hover:opacity-100 group-focus-visible:ml-0 group-focus-visible:w-3 group-focus-visible:opacity-100"
      />
    </button>
  );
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
  testId,
}: {
  stream: MediaStream;
  self?: boolean;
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
        muted={self}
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
          <Volume2 className="size-4" /> Tap to hear
        </button>
      )}
    </>
  );
}

/** The camera and mic buttons on your tile: the name tag's height (#17). */
const ICON_BUTTON =
  "grid h-6 w-6 shrink-0 place-items-center rounded-sm border border-[var(--person-color)] bg-paper text-ink hover:bg-ink/5 disabled:opacity-50";

/** Mute / Unmute, next to your camera button (only once your camera is on, and only if you have a mic). */
function MicButton({ call, controller }: { call: CallState; controller: CallController | null }) {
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
      data-testid="mic-toggle"
      className={ICON_BUTTON}
    >
      {call.mic ? (
        <Mic aria-hidden className="size-3.5" />
      ) : (
        <MicOff aria-hidden className="size-3.5" />
      )}
    </button>
  );
}

/**
 * Your camera button: an icon at the bottom right of your tile (#17). Before your camera is first on, it only shows
 * that it's off (Turn on camera is the big button in the middle: nothing happens before that click, #13 P1); then it
 * turns your camera off and on.
 */
function CameraButton({
  call,
  controller,
}: {
  call: CallState;
  controller: CallController | null;
}) {
  const cls = ICON_BUTTON;
  if (!call.local) {
    return (
      <span aria-hidden title="Your camera is off" className={cls}>
        <CameraOff className="size-3.5" />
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
      data-testid="camera-toggle"
      className={cls}
    >
      {call.camera ? (
        <Camera aria-hidden className="size-3.5" />
      ) : (
        <CameraOff aria-hidden className="size-3.5" />
      )}
    </button>
  );
}

function Message({ children }: { children: ReactNode }) {
  return (
    <div className="relative z-10 flex max-w-[90%] flex-col items-center gap-2 text-center">
      {children}
    </div>
  );
}

export function SelfTile({
  call,
  controller,
  accent,
  color = NO_COLOR,
  palette,
  label,
  speaking = false,
  role,
  rename,
  colourPicker,
  fill,
}: {
  /** See TileShape: shown in the photo's shape (#17). */
  fill?: boolean;
  call: CallState;
  controller: CallController | null;
  accent: Accent;
  /** Your colour (see Tile). */
  color?: string;
  palette?: Palette;
  label: string;
  /** In the lobby (#20 P11): the brush, first in the cluster, and its colour panel. */
  colourPicker?: ColourPickerProps;
  /** Your mic is picking you up right now. */
  speaking?: boolean;
  /** Your seat (see Tile). */
  role?: Role;
  /** Edit your name from your tag. */
  rename?: { name: string; onSave: (name: string) => void };
}) {
  return (
    <Tile
      accent={accent}
      color={color}
      palette={palette}
      label={label}
      muted={!!call.local && call.hasMic && !call.mic}
      speaking={speaking && !!call.local}
      role={role}
      testId="self-tile"
      rename={rename}
      fill={fill}
      buttons={
        // 🖌 🎙 📷, in that order (#20 P7; the brush only in the lobby).
        <>
          {colourPicker && <ColourBrush {...colourPicker} />}
          <MicButton call={call} controller={controller} />
          <CameraButton call={call} controller={controller} />
        </>
      }
    >
      {call.local ? (
        <>
          <Video stream={call.local} self hidden={!call.camera} testId="self-video" />
          {!call.camera && (
            <Message>
              <span className="font-hand text-xl text-ink-soft">camera off</span>
            </Message>
          )}
        </>
      ) : (
        <Message>
          {call.notice === "new-person" && (
            <p role="alert" className="text-xs font-medium text-pink-ink">
              Someone new took your partner&apos;s seat, so your camera turned off. Turn it on again
              if it&apos;s them.
            </p>
          )}
          {call.problem && (
            <p role="alert" className="text-xs font-medium text-pink-ink">
              {MEDIA_PROBLEM_MESSAGES[call.problem]}
            </p>
          )}
          {/* The first time, a big button so it's obvious (then the icon in the corner is the toggle). */}
          <button
            type="button"
            className={button.primary}
            disabled={call.starting || !controller}
            onClick={() => void controller?.turnOnCamera()}
          >
            <Camera className="size-4" />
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
  fill,
}: {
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
}) {
  // The name tag says "Waiting…" until they join, then their name.
  const label = present ? partnerName || "Partner" : "Waiting…";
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
        {leftMessage && (
          <Message>
            <span className="font-hand text-xl text-ink-soft">{leftMessage}</span>
          </Message>
        )}
      </Tile>
    );
  }
  const theirCameraOn = call.partnerMedia?.camera ?? false;
  const who = partnerName || "Your partner";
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
      fill={fill}
    >
      {call.remote && <Video stream={call.remote} hidden={!theirCameraOn} testId="partner-video" />}
      {call.link === "failed" ? (
        <Message>
          <p role="alert" className="text-xs font-medium text-pink-ink">
            Couldn&apos;t connect video. Some networks block it.
          </p>
          <button type="button" className={button.secondary} onClick={() => controller?.retry()}>
            Try again
          </button>
        </Message>
      ) : !call.local && call.partnerMedia ? (
        // They've turned their camera on; you'll see them once you turn yours on (nothing connects before your click).
        <Message>
          <span className="font-hand text-xl text-ink-soft">
            Turn on your camera to see {partnerName || "your partner"}
          </span>
        </Message>
      ) : !theirCameraOn ? (
        <Message>
          <span className="font-hand text-xl text-ink-soft">{who}&apos;s camera is off</span>
        </Message>
      ) : !call.remote || call.link === "connecting" ? (
        <Message>
          <span role="status" className="font-hand text-xl text-ink-soft">
            Connecting video…
          </span>
        </Message>
      ) : null}
    </Tile>
  );
}
