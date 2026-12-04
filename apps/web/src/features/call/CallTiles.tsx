"use client";

import { Camera, CameraOff, Mic, MicOff, Phone, Volume2 } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { button } from "@/components/ui/styles";
import type { CallState } from "./call";
import type { CallController } from "./call";
import { MEDIA_PROBLEM_MESSAGES, MIC_PROBLEM_MESSAGES } from "./media";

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
  testId?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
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

/** A <video> showing a live stream. Your own video is muted (no echo) and mirrored, like a mirror. */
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
        className={`absolute inset-0 size-full object-cover ${self ? "-scale-x-100" : ""} ${hidden ? "invisible" : ""}`}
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
}: {
  call: CallState;
  controller: CallController | null;
  accent: Accent;
  /** Your colour (see Tile). */
  color?: string;
  label: string;
  /** Your mic is picking you up right now. */
  speaking?: boolean;
}) {
  return (
    <Tile
      accent={accent}
      color={color}
      label={label}
      muted={!!call.local && !call.mic}
      speaking={speaking && !!call.local}
      testId="self-tile"
    >
      {call.local ? (
        <>
          <Video stream={call.local} self hidden={!call.camera} testId="self-video" />
          {!call.camera && (
            <Message>
              {call.cameraProblem && (
                <p role="alert" className="text-xs font-medium text-pink-ink">
                  {MEDIA_PROBLEM_MESSAGES[call.cameraProblem]}
                </p>
              )}
              <span className="font-hand text-xl text-ink-soft">camera off</span>
              {!call.hasCamera && (
                <span className="text-xs text-ink-soft">
                  You&apos;re in the call with sound only.
                </span>
              )}
            </Message>
          )}
        </>
      ) : (
        <Message>
          {call.notice === "new-person" && (
            <p role="alert" className="text-xs font-medium text-pink-ink">
              Someone new took your partner&apos;s seat, so you left the call. Join again if
              it&apos;s them.
            </p>
          )}
          {call.problem && (
            <p role="alert" className="text-xs font-medium text-pink-ink">
              {
                (call.problemWith === "mic" ? MIC_PROBLEM_MESSAGES : MEDIA_PROBLEM_MESSAGES)[
                  call.problem
                ]
              }
            </p>
          )}
          <button
            type="button"
            className={button.primary}
            disabled={call.starting || !controller}
            onClick={() => void controller?.joinCall()}
          >
            <Camera className="size-4" />
            {call.starting
              ? "Starting…"
              : call.problem && call.problemWith === "camera"
                ? "Try again"
                : "Join call"}
          </button>
          <button
            type="button"
            className={button.secondary}
            disabled={call.starting || !controller}
            onClick={() => void controller?.joinCall({ camera: false })}
          >
            <Phone className="size-4" />
            Join with sound only
          </button>
          {!call.problem && <span className="text-xs text-ink-soft">Your mic starts muted.</span>}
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
}) {
  const label = present ? partnerName || "Partner" : "Partner";
  if (!present) {
    return (
      <Tile accent={accent} color={color} label={label} dashed testId="partner-tile">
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
      muted={call.partnerMedia ? !call.partnerMedia.mic : false}
      speaking={speaking}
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
        // They're in the call; you'll see and hear them once you join it too (nothing connects before your click).
        <Message>
          <span className="font-hand text-xl text-ink-soft">
            Join the call to see and hear {partnerName || "your partner"}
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
}: {
  call: CallState;
  controller: CallController | null;
}) {
  if (!call.local || !controller) return null;
  return (
    <div className="mt-4 flex justify-center gap-3">
      <button
        type="button"
        className={button.secondary}
        aria-pressed={call.mic}
        disabled={!call.hasMic}
        title={call.hasMic ? undefined : "No microphone found"}
        onClick={() => controller.setMic(!call.mic)}
        data-testid="mic-toggle"
      >
        {call.mic ? <Mic className="size-4" /> : <MicOff className="size-4" />}
        {call.mic ? "Mute" : "Unmute"}
      </button>
      <button
        type="button"
        className={button.secondary}
        aria-pressed={call.camera}
        disabled={call.starting}
        onClick={() => void controller.setCamera(!call.camera)}
        data-testid="camera-toggle"
      >
        {call.camera ? <Camera className="size-4" /> : <CameraOff className="size-4" />}
        {call.camera ? "Turn camera off" : "Turn camera on"}
      </button>
    </div>
  );
}
