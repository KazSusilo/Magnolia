"use client";

import { Camera, CameraOff, Mic, MicOff, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { button } from "@/components/ui/styles";
import type { Role } from "@magnolia/shared";
import type { CallState } from "./call";
import type { CallController } from "./call";
import { MEDIA_PROBLEM_MESSAGES } from "./media";

type Accent = "pink" | "blue";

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
  label,
  muted,
  dashed,
  speaking = false,
  role,
  testId,
  children,
}: {
  accent: Accent;
  /** The person's colour (any CSS colour): the tile's border and speaking glow. */
  color: string;
  label: string;
  /** Show a "muted" icon next to the name. */
  muted?: boolean;
  dashed?: boolean;
  /** Glows while sound is coming through (like Discord's speaking ring). */
  speaking?: boolean;
  /** Whose seat this is: the host is always on the left, the guest on the right (on both screens). */
  role?: Role;
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      data-role={role}
      data-speaking={String(speaking)}
      style={{ "--person-color": color } as CSSProperties}
      className={`relative grid aspect-[4/3] place-items-center overflow-hidden rounded-md border-2 border-[var(--person-color)] bg-paper/80 transition-shadow duration-150 ${dashed ? "border-dashed" : ""} ${speaking ? "shadow-[0_0_0_4px_var(--person-color),0_0_18px_4px_var(--person-color)]" : ""}`}
    >
      {children}
      <span
        className={`absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1 truncate rounded-sm border border-ink px-2 py-0.5 text-xs font-semibold ${TAG[accent]}`}
      >
        {muted && <MicOff aria-label="muted" className="size-3" />}
        {label}
      </span>
    </div>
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
  label,
  speaking = false,
  role,
}: {
  call: CallState;
  controller: CallController | null;
  accent: Accent;
  /** Your colour (see Tile). */
  color?: string;
  label: string;
  /** Your mic is picking you up right now. */
  speaking?: boolean;
  /** Your seat (see Tile). */
  role?: Role;
}) {
  return (
    <Tile
      accent={accent}
      color={color}
      label={label}
      muted={!!call.local && call.hasMic && !call.mic}
      speaking={speaking && !!call.local}
      role={role}
      testId="self-tile"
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
  partnerName,
  present,
  speaking = false,
  role,
}: {
  call: CallState;
  controller: CallController | null;
  accent: Accent;
  /** Your partner's colour (see Tile). */
  color?: string;
  partnerName: string | null;
  present: boolean;
  /** Sound from your partner is arriving right now. */
  speaking?: boolean;
  /** Their seat (see Tile). */
  role?: Role;
}) {
  const label = present ? partnerName || "Partner" : "Partner";
  if (!present) {
    return (
      <Tile accent={accent} color={color} label={label} dashed role={role} testId="partner-tile">
        <span className="font-hand text-xl text-ink-soft">waiting…</span>
      </Tile>
    );
  }
  const theirCameraOn = call.partnerMedia?.camera ?? false;
  const who = partnerName || "Your partner";
  return (
    <Tile
      accent={accent}
      color={color}
      label={label}
      muted={!!call.partnerMedia && call.partnerMedia.hasMic !== false && !call.partnerMedia.mic}
      speaking={speaking}
      role={role}
      testId="partner-tile"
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

export function CallControls({
  call,
  controller,
  inline,
}: {
  call: CallState;
  controller: CallController | null;
  /** Sit in a row with other buttons (no row of its own). */
  inline?: boolean;
}) {
  if (!call.local || !controller) return null;
  return (
    <div className={inline ? "contents" : "mt-4 flex justify-center gap-3"}>
      {/* No mic (none, or blocked): nothing to mute, so no button. */}
      {call.hasMic && (
        <button
          type="button"
          className={button.secondary}
          aria-pressed={call.mic}
          onClick={() => controller.setMic(!call.mic)}
          data-testid="mic-toggle"
        >
          {call.mic ? <Mic className="size-4" /> : <MicOff className="size-4" />}
          {call.mic ? "Mute" : "Unmute"}
        </button>
      )}
      <button
        type="button"
        className={button.secondary}
        aria-pressed={call.camera}
        disabled={call.starting}
        onClick={() => controller.setCamera(!call.camera)}
        data-testid="camera-toggle"
      >
        {call.camera ? <Camera className="size-4" /> : <CameraOff className="size-4" />}
        {call.camera ? "Turn camera off" : "Turn camera on"}
      </button>
    </div>
  );
}
