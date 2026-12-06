"use client";

import {
  LAYOUTS,
  nextTimer,
  canChooseCrop,
  nextPhotoAt,
  photoCount,
  photoMoment,
  secondsPerPhoto,
  settleShoot,
  type BoothState,
  type Role,
  type ShootSettings,
} from "@magnolia/shared";
import { Hand, Timer } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from "react";
import type { TileShape } from "@/features/call/CallTiles";
import { capturePhoto } from "./photo";
import { ReadyBox, SwapSidesButton } from "./LayoutStep";

/**
 * The Shoot step (#17): Get ready (settings, I'm ready), then the shoot itself (the countdown over the centred
 * cameras, the photos filling up). The room referees; this browser runs the countdown on the room's clock and
 * takes your own photo at each moment. Photos stay in this tab.
 */

/** How photos are taken (replaceable in tests). */
export interface ShootDeps {
  /** Takes your photo now (null if your camera has no picture yet). */
  capture: (photoAspect: number, crop: ShootSettings["crop"]) => Promise<Blob | null>;
  toUrl: (photo: Blob) => string;
}

const defaultDeps: ShootDeps = {
  capture: (aspect, crop) => {
    const video = document.querySelector<HTMLVideoElement>('[data-testid="self-video"]');
    return video ? capturePhoto(video, aspect, crop) : Promise.resolve(null);
  },
  toUrl: (photo) => URL.createObjectURL(photo),
};

/** A photo you took: its picture, and who was on the left when you took it. */
interface LocalPhoto {
  url: string;
  left: Role;
}

/** A photo whose moment passed more than this long ago (the tab was asleep) isn't taken late. */
const LATE_MS = 1000;
const FLASH_MS = 400;
const TAKEN_SAY_MS = 1500;

function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const q = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      q?.addEventListener?.("change", onChange);
      return () => q?.removeEventListener?.("change", onChange);
    },
    () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    () => false,
  );
}

/**
 * The shoot's clock and your photos: ticks on the room's clock, takes your photo at each moment of a run
 * (never late), and keeps only the photos the room counts.
 */
export function useShoot({
  booth,
  clockOffset,
  canTake,
  deps = defaultDeps,
}: {
  booth: BoothState;
  /** How far the room's clock is ahead of this browser's. */
  clockOffset: number;
  /** Your camera is on and you're connected (else no photo is taken). */
  canTake: boolean;
  deps?: ShootDeps;
}) {
  const [now, setNow] = useState(() => Date.now() + clockOffset);
  const [photos, setPhotos] = useState<Map<number, LocalPhoto>>(() => new Map());
  const [takenAt, setTakenAt] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  useEffect(() => {
    if (flash === null) return;
    const t = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(t);
  }, [flash]);
  const handled = useRef(new Set<string>());
  const run = booth.shoot.run;
  const base = booth.shoot.photos.length;

  // Fresh values for the timer loop below (it shouldn't restart on every booth update).
  const live = useRef({ booth, canTake, deps, clockOffset });
  useEffect(() => {
    live.current = { booth, canTake, deps, clockOffset };
  });

  useEffect(() => {
    if (!run) return;
    const timerSeconds = secondsPerPhoto(booth.shoot);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const { booth: b, canTake: ok, deps: d, clockOffset: offset } = live.current;
      const t = Date.now() + offset;
      for (let j = 0; j < run.count; j++) {
        const at = photoMoment(run, timerSeconds, j);
        const key = `${run.startedAt}:${j}`;
        if (at > t || handled.current.has(key)) continue;
        handled.current.add(key);
        if (!ok || t - at > LATE_MS) continue; // (camera off, offline, or the tab slept through it)
        const index = base + j;
        const left = b.left;
        const aspect = LAYOUTS.find((l) => l.id === b.layout)!.photoAspect;
        setTakenAt(t);
        setFlash(t);
        void d.capture(aspect, b.shoot.crop).then((photo) => {
          if (!photo) return;
          const url = d.toUrl(photo);
          setPhotos((m) => new Map(m).set(index, { url, left }));
        });
      }
      setNow(t);
      // Wake at the next whole second before the next photo (for the countdown), or at the photo itself.
      const next = nextPhotoAt({ ...b, shoot: { ...b.shoot, run } }, t);
      if (next === null) {
        // One last tick when the last photo is 1 s old: the shoot is over (as the room will say too).
        const over = photoMoment(run, timerSeconds, run.count - 1) + 1000 - t;
        if (over > 0) timeout = setTimeout(tick, over);
        return;
      }
      const untilNextSecond = (next - t) % 1000 || 1000;
      timeout = setTimeout(tick, Math.max(16, untilNextSecond));
    };
    tick();
    return () => clearTimeout(timeout);
  }, [run, base, booth.shoot]);

  // Keep only the photos the room counts (a stop right after a photo drops it on both screens; P21).
  const counted = run ? base + run.count : base;
  useEffect(() => {
    const extra = [...photos.keys()].filter((i) => i >= counted);
    if (extra.length === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- (dropping what the room didn't count)
    setPhotos((m) => {
      const kept = new Map(m);
      for (const i of extra) kept.delete(i);
      return kept;
    });
  }, [photos, counted]);

  // Back on Get ready (Back to Layout and in again): a clean slate.
  useEffect(() => {
    if (booth.shoot.photos.length > 0 || booth.shoot.run) return;
    if (photos.size === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPhotos(new Map());
  }, [booth.shoot.photos.length, booth.shoot.run, photos.size]);

  // The booth as of now (a run whose last photo has passed is over, here too).
  const shown = run ? settleShoot(booth, now) : booth;
  const next = run ? nextPhotoAt(booth, now) : null;
  const msLeft = next === null ? null : next - now;
  const nextNumber =
    run && next !== null
      ? base +
        [...Array(run.count).keys()].findIndex(
          (j) => photoMoment(run, secondsPerPhoto(booth.shoot), j) === next,
        ) +
        1
      : shown.shoot.photos.length + 1;
  return {
    shown,
    photos,
    /** Seconds to the next photo (rounded up), while a run is going. */
    secondsLeft: msLeft === null ? null : Math.ceil(msLeft / 1000),
    nextNumber,
    /** The room's clock at the last tick. */
    now,
    justTaken: takenAt !== null && now - takenAt < TAKEN_SAY_MS,
    flash,
  };
}

// --- Pieces ---

/**
 * How wide the cameras are shown: as wide as fits, but no taller than `maxHeight` (Halves: the photo's shape; Full:
 * two 16:9 cameras side by side, 32:9).
 */
export function frameWidth(booth: BoothState, maxHeight: string): string {
  const aspect =
    booth.shoot.crop === "halves"
      ? LAYOUTS.find((l) => l.id === booth.layout)!.photoAspect
      : 32 / 9;
  return `min(100%, calc(${maxHeight} * ${aspect}))`;
}

/** The videos, in the photo's shape: Halves joined in the middle, Full side by side (#17 P4). */
export function PhotoFrame({
  booth,
  tiles,
  maxHeight = "60vh",
  children,
}: {
  booth: BoothState;
  tiles: (shape: TileShape) => ReactNode;
  maxHeight?: string;
  children?: ReactNode;
}) {
  const aspect = LAYOUTS.find((l) => l.id === booth.layout)!.photoAspect;
  const halves = booth.shoot.crop === "halves";
  return (
    <div
      data-testid="photo-frame"
      data-crop={booth.shoot.crop}
      data-aspect={String(aspect)}
      // Halves: the photo's own shape, the two halves joined. Full: two whole cameras side by side, each border
      // fitting its picture (two 16:9 cameras: 32:9 together).
      style={{
        ...(halves ? { aspectRatio: String(aspect) } : {}),
        width: frameWidth(booth, maxHeight),
      }}
      className={`relative mx-auto grid grid-cols-2 ${halves ? "gap-0" : "items-center gap-2"}`}
    >
      {tiles(halves ? { fill: true, fit: "cover" } : { ownShape: true, fit: "contain" })}
      {children}
    </div>
  );
}

/** The numbered slots, one per photo, filling up as they're taken (#17 P5, P16). */
export function PhotoSlots({
  booth,
  photos,
  you,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  you: Role;
}) {
  const count = photoCount(booth.layout);
  const aspect = LAYOUTS.find((l) => l.id === booth.layout)!.photoAspect;
  const fit = booth.shoot.crop === "halves" ? "object-cover" : "object-contain";
  return (
    <ol aria-label="Photos" className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-6">
      {Array.from({ length: count }, (_, i) => {
        const mine = photos.get(i);
        const left = booth.shoot.photos[i] ?? mine?.left;
        if (!left) {
          return (
            <li
              key={i}
              style={{ aspectRatio: String(aspect) }}
              className="grid place-items-center rounded-md border-2 border-dashed border-ink/25 text-sm text-ink-soft"
            >
              {i + 1}
            </li>
          );
        }
        const yours = (
          <div key="you" data-testid="your-half" className="relative overflow-hidden bg-paper">
            {mine ? (
              // eslint-disable-next-line @next/next/no-img-element -- a local blob: URL, nothing to optimise
              <img
                src={mine.url}
                alt={`Photo ${i + 1}, your half`}
                className={`absolute inset-0 size-full ${fit}`}
              />
            ) : (
              <span className="grid size-full place-items-center p-1 text-center text-[0.6rem] text-ink-soft">
                Not taken
              </span>
            )}
          </div>
        );
        const theirs = (
          <div
            key="partner"
            data-testid="partner-half"
            className="grid place-items-center bg-ink/5 p-1 text-center text-[0.6rem] leading-tight text-ink-soft"
          >
            Arrives with a later update
          </div>
        );
        return (
          <li
            key={i}
            style={{ aspectRatio: String(aspect) }}
            className="grid grid-cols-2 overflow-hidden rounded-md border-2 border-ink"
          >
            {left === you ? [yours, theirs] : [theirs, yours]}
          </li>
        );
      })}
    </ol>
  );
}

/** How wide the big preview (next to the cameras during the shoot) is: matches CardPreview's `large` sizes. */
export function previewWidth(booth: BoothState): string {
  const layout = LAYOUTS.find((l) => l.id === booth.layout)!;
  return layout.format === "strip"
    ? "6rem"
    : layout.orientation === "sideways"
      ? "13.5rem"
      : "12rem";
}

/**
 * A true-to-scale drawing of your strip or card (#17 P5): its photo slots where they'll print, filled with your
 * first photos as you take them (Pick, later, chooses which go in). Strips are 2×6 in, cards 4×6 upright or 6×4
 * sideways; a Polaroid has its thick bottom border.
 */
export function CardPreview({
  booth,
  photos,
  you,
  large = false,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  you: Role;
  /** Bigger, next to the cameras during the shoot. */
  large?: boolean;
}) {
  const layout = LAYOUTS.find((l) => l.id === booth.layout)!;
  const sideways = layout.orientation === "sideways";
  // To scale: strips 2×6 in (1:3), upright cards 4×6 (2:3), sideways cards 6×4 (3:2).
  const size =
    layout.format === "strip"
      ? large
        ? "h-72 w-24"
        : "h-40 w-[3.333rem]"
      : sideways
        ? large
          ? "h-36 w-54"
          : "h-28 w-[10.5rem]"
        : large
          ? "h-72 w-48"
          : "h-40 w-[6.667rem]";
  const grid = layout.id === "grid" ? "grid-cols-2" : "grid-cols-1";
  const full = booth.shoot.crop === "full";
  return (
    <div
      data-testid="card-preview"
      data-format={layout.format}
      data-orientation={layout.orientation}
      aria-label={`Your ${layout.format === "strip" ? "strip" : "card"}: ${layout.name}`}
      role="img"
      className={`mx-auto grid ${grid} content-start gap-1 rounded-sm border border-ink/30 bg-paper p-1.5 shadow-sm ${size} ${layout.id === "polaroid" ? "pb-6" : ""}`}
    >
      {Array.from({ length: layout.shots }, (_, i) => {
        const mine = photos.get(i);
        const left = booth.shoot.photos[i] ?? mine?.left ?? booth.left;
        const yours = (
          <div key="you" className="relative overflow-hidden bg-ink/10">
            {mine && (
              // eslint-disable-next-line @next/next/no-img-element -- a local blob: URL
              <img
                src={mine.url}
                alt={`Preview: photo ${i + 1}`}
                className={`absolute inset-0 size-full ${full ? "object-contain" : "object-cover"}`}
              />
            )}
          </div>
        );
        const theirs = <div key="partner" className="bg-ink/5" />;
        return (
          <div
            key={i}
            data-testid="preview-slot"
            style={{ aspectRatio: String(layout.photoAspect) }}
            className={`grid grid-cols-2 overflow-hidden ${full ? "gap-px" : ""}`}
          >
            {left === you ? [yours, theirs] : [theirs, yours]}
          </div>
        );
      })}
    </div>
  );
}

/** "Sam left, so the shoot stopped" (#17 P19, P20). */
export function stoppedText(
  stopped: BoothState["shoot"]["stopped"],
  you: Role,
  partnerName: string,
): string {
  if (!stopped) return "";
  const them = partnerName || "Your partner";
  const mine = stopped.by === you;
  switch (stopped.reason) {
    case "stop":
      return mine ? "You stopped the shoot" : `${them} stopped the shoot`;
    case "camera-off":
      return mine
        ? "Your camera is off, so the shoot stopped"
        : `${them}'s camera is off, so the shoot stopped`;
    case "left":
      return mine
        ? "Your connection dropped, so the shoot stopped"
        : `${them} left, so the shoot stopped`;
    case "connection":
      return "Lost the video connection, so the shoot stopped";
  }
}

/** The Get ready settings: 1 by 1 (off: automatic, on: manual) and Halves or Full (#17 P6). */
export function ShootSettingsBar({
  booth,
  onChange,
}: {
  booth: BoothState;
  onChange: (s: ShootSettings) => void;
}) {
  const { timer, oneByOne, crop } = booth.shoot;
  const settings = { timer, oneByOne, crop };
  const tile =
    "flex flex-col items-center gap-1 rounded-md border-2 px-3 py-2 text-sm font-semibold";
  const selected = "border-pink-ink bg-pink-tint text-pink-ink";
  const unselected = "border-ink/15 bg-paper text-ink-soft hover:border-ink/40";
  return (
    <div className="flex flex-wrap justify-center gap-2">
      {/* The timer: click to cycle 3 → 5 → 10, in either mode (1 by 1: after you both press Take photo). */}
      <button
        type="button"
        data-testid="timer"
        aria-label={`Timer: ${timer} seconds`}
        title={
          oneByOne
            ? `${timer} seconds after you both press Take photo`
            : `${timer} seconds between photos`
        }
        className={`${tile} ${unselected} min-w-16`}
        onClick={() => onChange({ ...settings, timer: nextTimer(timer) })}
      >
        <Timer aria-hidden className="size-5" />
        {timer}s
      </button>
      <button
        type="button"
        aria-pressed={oneByOne}
        className={`${tile} ${oneByOne ? selected : unselected} min-w-16`}
        onClick={() => onChange({ ...settings, oneByOne: !oneByOne })}
      >
        <Hand aria-hidden className="size-5" />1 by 1
      </button>
      {canChooseCrop(booth.layout) && (
        <div role="radiogroup" aria-label="Photo" className="flex gap-2">
          {(["halves", "full"] as const).map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={crop === c}
              data-size="equal"
              className={`${tile} w-20 ${crop === c ? selected : unselected}`}
              onClick={() => crop !== c && onChange({ ...settings, crop: c })}
            >
              <CropDrawing kind={c} />
              {c === "halves" ? "Halves" : "Full"}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * A tiny drawing of a photo, the same size for both: Halves is one frame split down the middle (half each);
 * Full is two whole frames side by side (each of you, whole and smaller).
 */
function CropDrawing({ kind }: { kind: "halves" | "full" }) {
  return (
    <svg
      data-testid="crop-drawing"
      data-kind={kind}
      aria-hidden
      viewBox="0 0 32 18"
      className="h-[18px] w-8"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      {kind === "halves" ? (
        <>
          <rect x="1" y="1" width="30" height="16" rx="1.5" />
          <line x1="16" y1="1" x2="16" y2="17" />
        </>
      ) : (
        <>
          <rect x="1" y="5" width="14" height="8" rx="1" />
          <rect x="17" y="5" width="14" height="8" rx="1" />
        </>
      )}
    </svg>
  );
}

/** The right-hand panel on Get ready (Back is at the top left of the cameras instead). */
export function GetReadyPanel({
  booth,
  you,
  partnerName,
  cameraOn,
  headingRef,
  photos,
  onChange,
  onReady,
  onSwap,
  changes,
}: {
  booth: BoothState;
  you: Role;
  partnerName: string;
  cameraOn: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  photos: Map<number, LocalPhoto>;
  onChange: (s: ShootSettings) => void;
  onReady: (ready: boolean) => void;
  onSwap: () => void;
  changes: ReactNode;
}) {
  const count = photoCount(booth.layout);
  return (
    <>
      <h2 ref={headingRef} tabIndex={-1} className="text-center font-hand text-2xl outline-none">
        Get ready
      </h2>
      <p className="text-center text-sm text-ink-soft">
        {count} photos,{" "}
        {booth.shoot.oneByOne
          ? "each when you both press Take photo"
          : `one every ${booth.shoot.timer} seconds`}
      </p>
      <ShootSettingsBar booth={booth} onChange={onChange} />
      <div className="flex justify-center">
        <SwapSidesButton onSwap={onSwap} />
      </div>
      <CardPreview booth={booth} photos={photos} you={you} />
      {changes}
      <div className="mt-auto flex flex-col items-center gap-2">
        <ReadyBox
          you={you}
          ready={booth.ready}
          partnerName={partnerName}
          onReady={onReady}
          label="I'm ready"
          disabled={!cameraOn}
        />
        {!cameraOn && <p className="text-sm text-pink-ink">Turn on your camera to take photos</p>}
      </div>
    </>
  );
}

/** Over the cameras: the 3 / 2 / 1, and the flash (#17 P11, P14). */
export function CountdownOverlay({
  secondsLeft,
  flash,
}: {
  secondsLeft: number | null;
  flash: number | null;
}) {
  const reduced = usePrefersReducedMotion();
  return (
    <>
      {secondsLeft !== null && secondsLeft <= 3 && secondsLeft > 0 && (
        <div
          data-testid="countdown"
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 grid place-items-center font-hand text-[8rem] font-bold text-paper [text-shadow:0_4px_16px_rgb(0_0_0/0.5)]"
        >
          {secondsLeft}
        </div>
      )}
      {flash !== null && (
        <div
          key={flash}
          data-testid="flash"
          data-motion={reduced ? "reduced" : "full"}
          aria-hidden
          className={
            reduced
              ? "pointer-events-none absolute inset-0 z-30 rounded-md border-8 border-paper"
              : "pointer-events-none absolute inset-0 z-30 animate-[flash_400ms_ease-out_forwards] bg-white"
          }
        />
      )}
    </>
  );
}
