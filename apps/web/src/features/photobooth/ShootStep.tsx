"use client";

import {
  LAYOUTS,
  LIMITS,
  nextTimer,
  nextPhotoAt,
  photoCount,
  photoMoment,
  secondsPerPhoto,
  settleShoot,
  type BoothState,
  type Role,
  type ShootRun,
  type ShootSettings,
} from "@magnolia/shared";
import { Pointer, Timer } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { TileShape } from "@/features/call/CallTiles";
import { realMs, roomGameNow } from "@/features/rooms/gameClock";
import { capturePhoto } from "./photo";
import {
  PhotoExchange,
  decodeImage,
  type PartnerHas,
  type PhotoChannelLike,
} from "./photoExchange";
import { browserPhotoStore, type PhotoStore } from "./photoStore";
import type { CardFileDeps } from "./StyleStep";

/**
 * The Shoot step (#17): Get ready (settings, I'm ready), then the shoot itself (the countdown over the centred
 * cameras, the photos filling up). The room referees; this browser runs the countdown on the room's clock and
 * takes your own photo at each moment. Photos stay in this tab.
 */

/** How photos are taken (replaceable in tests). */
export interface ShootDeps {
  /**
   * Takes a photo now (null if there's no picture yet): `you` from your own camera (full resolution); `partner`
   * from their video on your screen, a preview of their half until #18 sends their real photo.
   */
  capture: (photoAspect: number, who: "you" | "partner") => Promise<Blob | null>;
  toUrl: (photo: Blob) => string;
  /** Releases a photo's image from memory (once it isn't shown any more). */
  revoke: (url: string) => void;
  /** This browser's photo storage (#17 P23). */
  store: PhotoStore;
  /** A received photo's size in pixels, or null if it doesn't open (#18 P4). */
  decode: (photo: Blob) => Promise<{ width: number; height: number } | null>;
  /** The Done screen (#19 P6): draws the card as a JPEG, and saves it (the browser's own if not given). */
  makeCard?: CardFileDeps["makeCard"];
  saveFile?: CardFileDeps["saveFile"];
}

const defaultDeps: ShootDeps = {
  capture: (aspect, who) => {
    const id = who === "you" ? "self-video" : "partner-video";
    const video = document.querySelector<HTMLVideoElement>(`[data-testid="${id}"]`);
    return video ? capturePhoto(video, aspect) : Promise.resolve(null);
  },
  toUrl: (photo) => URL.createObjectURL(photo),
  revoke: (url) => URL.revokeObjectURL(url),
  store: browserPhotoStore,
  decode: decodeImage,
};

/** A photo: your half, your partner's (a preview until their real one arrives, #18), and who was on the left. */
export interface LocalPhoto {
  url: string;
  partnerUrl?: string;
  left: Role;
  /** The JPEGs (to send: yours, and theirs back if they lose it). */
  you?: Blob;
  partner?: Blob;
  /** Their half is their real photo, from their browser (not the preview). */
  partnerFull?: boolean;
}

/** Releases a photo's images from memory (they're object URLs of the JPEGs). */
function releasePhoto(p: LocalPhoto | undefined, revoke: (url: string) => void) {
  if (p?.url) revoke(p.url);
  if (p?.partnerUrl) revoke(p.partnerUrl);
}

/**
 * A photo whose moment passed more than this long ago (the tab was asleep) isn't taken late. Real time on purpose
 * (#85 P16): it's how long a sleeping tab or a slow message may be, which a fast test room doesn't speed up, so it's
 * compared with the real time since the moment (`realMs`), not the game time.
 */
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
 * (never late), and keeps only the photos the room counts. The room's clock is its game clock (#85 P16): real time
 * in a real room; in a fast test room its moments come sooner, and this browser's timers wait the real time
 * (`realMs`). The flash and "Taken" stay real time (they're only for the eye).
 */
export function useShoot({
  code,
  booth,
  you,
  clockOffset,
  canTake,
  channel = null,
  deps = defaultDeps,
}: {
  /** The booth's code (whose photos this browser keeps). */
  code: string;
  booth: BoothState;
  /** Your seat (so the photos aren't sent to someone new in your partner's: #25 P9). */
  you: Role;
  /** How far the room's clock is ahead of this browser's. */
  clockOffset: number;
  /** Your camera is on and you're connected (else no photo is taken). */
  canTake: boolean;
  /** The direct channel to your partner's browser, for sending the photos (#18). */
  channel?: PhotoChannelLike | null;
  deps?: ShootDeps;
}) {
  const [now, setNow] = useState(() => roomGameNow(clockOffset));
  const partnerIsNew = booth.newPerson[you === "host" ? "guest" : "host"];
  const [photos, setPhotos] = useState<Map<number, LocalPhoto>>(() => new Map());
  // The photos as of right now (not the last render): changes go through here, so two arriving before a
  // re-render each see the other (and release the image they replace).
  const latest = useRef(photos);
  const changePhotos = useCallback(
    (change: (m: Map<number, LocalPhoto>) => Map<number, LocalPhoto>) => {
      const next = change(latest.current);
      if (next === latest.current) return;
      latest.current = next;
      setPhotos(next);
    },
    [],
  );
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
  const live = useRef({ booth, canTake, deps, clockOffset, code });
  useEffect(() => {
    live.current = { booth, canTake, deps, clockOffset, code };
  });

  // Takes photo `index` now: your half, and what you saw of your partner (their half's preview; #18 sends the real one).
  const take = useCallback(
    (index: number, left: "host" | "guest", t: number) => {
      const { booth: b, deps: d } = live.current;
      const aspect = LAYOUTS.find((l) => l.id === b.layout)!.photoAspect;
      setTakenAt(t);
      setFlash(t);
      void d.capture(aspect, "you").then((photo) => {
        if (!photo) return;
        const url = d.toUrl(photo);
        const old = latest.current.get(index)?.url;
        if (old) d.revoke(old); // (one sent back while yours was landing)
        changePhotos((m) => new Map(m).set(index, { ...m.get(index), url, you: photo, left }));
        void d.store.save(live.current.code, index, { left, you: photo });
      });
      void d.capture(aspect, "partner").then((photo) => {
        if (!photo || latest.current.get(index)?.partnerFull) return; // (their real one is here)
        const partnerUrl = d.toUrl(photo);
        changePhotos((m) => {
          const mine = m.get(index);
          return new Map(m).set(index, {
            url: mine?.url ?? "",
            ...mine,
            partnerUrl,
            partner: photo,
            left,
          });
        });
        void d.store.save(live.current.code, index, { left, partner: photo });
      });
    },
    [changePhotos],
  );

  // Photo images are released from memory once they aren't shown (dropped, starting over, leaving the page).
  useEffect(
    () => () => {
      for (const p of latest.current.values()) releasePhoto(p, live.current.deps.revoke);
    },
    [],
  );

  // The photo exchange with your partner's browser (#18): one per booth. (Made before the effects below that feed
  // it, which run after this one, in order.)
  const exchange = useRef<PhotoExchange | null>(null);
  const [partnerHas, setPartnerHas] = useState<PartnerHas | null>(null);
  useEffect(() => {
    const ex = new PhotoExchange({
      decode: (photo) => live.current.deps.decode(photo),
      onPartnerHas: setPartnerHas,
      onPhoto: (index, whose, photo) => {
        const { deps: d, code: c, booth: b } = live.current;
        const old = latest.current.get(index);
        const left = b.shoot.photos[index] ?? old?.left ?? b.left;
        const url = d.toUrl(photo);
        const replaced = whose === "partner" ? old?.partnerUrl : old?.url;
        if (replaced) d.revoke(replaced);
        changePhotos((m) => {
          const now = m.get(index);
          return new Map(m).set(
            index,
            whose === "partner"
              ? {
                  url: now?.url ?? "",
                  ...now,
                  partnerUrl: url,
                  partner: photo,
                  partnerFull: true,
                  left,
                }
              : { ...now, url, you: photo, left },
          );
        });
        void d.store.save(
          c,
          index,
          whose === "partner" ? { left, partner: photo, partnerFull: true } : { left, you: photo },
        );
      },
    });
    exchange.current = ex;
    return () => {
      ex.destroy();
      exchange.current = null;
    };
  }, [code, changePhotos]);

  // Back in (left and came back, a reload, a new tab): the photos this browser kept (#17 P23).
  useEffect(() => {
    let gone = false;
    void live.current.deps.store.load(code).then((kept) => {
      if (gone || kept.length === 0) return;
      const { toUrl } = live.current.deps;
      changePhotos((m) => {
        const next = new Map(m);
        for (const k of kept) {
          if (next.has(k.index)) continue; // (a newer one, taken since)
          next.set(k.index, {
            url: k.you ? toUrl(k.you) : "",
            ...(k.partner ? { partnerUrl: toUrl(k.partner), partner: k.partner } : {}),
            ...(k.you ? { you: k.you } : {}),
            ...(k.partnerFull ? { partnerFull: true } : {}),
            left: k.left,
          });
        }
        return next;
      });
    });
    return () => {
      gone = true;
    };
  }, [code, changePhotos]);

  useEffect(() => {
    if (!run) return;
    const timerSeconds = secondsPerPhoto(booth.shoot);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const { booth: b, canTake: ok, clockOffset: offset } = live.current;
      const t = roomGameNow(offset);
      for (let j = 0; j < run.count; j++) {
        const at = photoMoment(run, timerSeconds, j);
        const key = `${run.startedAt}:${j}`;
        if (at > t || handled.current.has(key)) continue;
        handled.current.add(key);
        if (!ok || realMs(t - at) > LATE_MS) continue; // (camera off, offline, or the tab slept through it)
        take(base + j, b.left, t);
      }
      setNow(t);
      // Wake at the next whole second before the next photo (for the countdown), or at the photo itself.
      const next = nextPhotoAt({ ...b, shoot: { ...b.shoot, run } }, t);
      if (next === null) {
        // One last tick when the last photo is 1 s old: the shoot is over (as the room will say too).
        const over = photoMoment(run, timerSeconds, run.count - 1) + 1000 - t;
        if (over > 0) timeout = setTimeout(tick, realMs(over));
        return;
      }
      const untilNextSecond = (next - t) % 1000 || 1000;
      timeout = setTimeout(tick, Math.max(16, realMs(untilNextSecond)));
    };
    tick();
    return () => clearTimeout(timeout);
  }, [run, base, booth.shoot, take]);

  // The room's stop can keep a photo whose moment this browser hasn't reached yet (its clock a little behind, or
  // the message crossed): take it now, so both halves exist (#34 P6).
  const lastRun = useRef<{ run: ShootRun; base: number; timer: number } | null>(null);
  useEffect(() => {
    const before = lastRun.current;
    lastRun.current = run ? { run, base, timer: secondsPerPhoto(booth.shoot) } : null;
    if (run || !before) return;
    const { canTake: ok, booth: b, clockOffset: offset } = live.current;
    const t = roomGameNow(offset);
    for (let j = 0; before.base + j < base && j < before.run.count; j++) {
      const key = `${before.run.startedAt}:${j}`;
      if (handled.current.has(key)) continue;
      handled.current.add(key);
      const at = photoMoment(before.run, before.timer, j);
      if (!ok || realMs(t - at) > LATE_MS) continue;
      take(before.base + j, b.shoot.photos[before.base + j] ?? b.left, t);
    }
  }, [run, base, booth.shoot, take]);

  // Keep only the photos the room counts (a stop right after a photo drops it on both screens; P21).
  const counted = run ? base + run.count : base;
  useEffect(() => {
    const extra = [...photos.keys()].filter((i) => i >= counted);
    if (extra.length === 0) return;
    for (const i of extra) releasePhoto(photos.get(i), live.current.deps.revoke);
    changePhotos((m) => {
      const kept = new Map(m);
      for (const i of extra) kept.delete(i);
      return kept;
    });
    for (const i of extra) void live.current.deps.store.remove(live.current.code, i);
  }, [photos, counted, changePhotos]);

  // Starting over (back in the lobby (#25 P4), on Layout, or an empty Get ready): a clean slate, here and in this
  // browser's storage. Never on Pick or later: Pick needs the photos (#17 P23).
  const startingOver =
    booth.step === "lobby" ||
    booth.step === "layout" ||
    (booth.step === "shoot" &&
      booth.shoot.screen === "get-ready" &&
      booth.shoot.photos.length === 0);
  useEffect(() => {
    if (!startingOver) return;
    exchange.current?.reset();
    void live.current.deps.store.clear(live.current.code);
    if (photos.size === 0) return;
    for (const p of latest.current.values()) releasePhoto(p, live.current.deps.revoke);
    changePhotos(() => new Map());
  }, [startingOver, photos.size, changePhotos]);

  // The booth as of now (a run whose last photo has passed is over, here too).
  const shown = run ? settleShoot(booth, now) : booth;

  // Sending the photos to your partner, and receiving theirs (#18 P1–P4): straight between your browsers.
  // Sent once the room counts them for good (1 s after each); accepted while they count or are being taken.
  const taken = run
    ? base +
      [...Array(run.count).keys()].filter(
        (j) => photoMoment(run, secondsPerPhoto(booth.shoot), j) + LIMITS.photoGraceMs <= now,
      ).length
    : shown.shoot.photos.length;
  useEffect(() => {
    const mine = new Map<number, Blob>();
    const theirs = new Map<number, Blob>();
    for (const [i, p] of photos) {
      if (p.you) mine.set(i, p.you);
      if (p.partnerFull && p.partner) theirs.set(i, p.partner);
    }
    exchange.current?.update({ taken, counting: counted, mine, theirs, withhold: partnerIsNew });
  }, [photos, taken, counted, partnerIsNew]);
  useEffect(() => {
    exchange.current?.attach(channel);
  }, [channel, code]);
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
    /** What your partner's browser holds (null: not connected), so a photo neither of you has shows as lost. */
    partnerHas,
    /** Seconds to the next photo (rounded up), while a run is going. */
    secondsLeft: msLeft === null ? null : Math.ceil(msLeft / 1000),
    /** The same, exactly (the countdown bar drains smoothly from it, #32 P22). */
    msLeft,
    /** When the next photo is taken (room clock): one bar per photo. */
    nextAt: next,
    nextNumber,
    /** The room's clock at the last tick. */
    now,
    justTaken: takenAt !== null && realMs(now - takenAt) < TAKEN_SAY_MS,
    flash,
  };
}

// --- Pieces ---

/** How wide the cameras are shown: as wide as fits, but no taller than `maxHeight` (in the photo's shape). */
export function frameWidth(booth: BoothState, maxHeight: string): string {
  const aspect = LAYOUTS.find((l) => l.id === booth.layout)!.photoAspect;
  return `min(100%, calc(${maxHeight} * ${aspect}))`;
}

/** The videos, in the photo's shape, the two halves joined in the middle (#17 P4). */
export function PhotoFrame({
  booth,
  tiles,
  maxHeight,
  children,
}: {
  booth: BoothState;
  tiles: (shape: TileShape) => ReactNode;
  /** No taller than this (small enough that the photos under the cameras show without scrolling). */
  maxHeight: string;
  children?: ReactNode;
}) {
  const aspect = LAYOUTS.find((l) => l.id === booth.layout)!.photoAspect;
  return (
    <div
      data-testid="photo-frame"
      data-aspect={String(aspect)}
      style={{ aspectRatio: String(aspect), width: frameWidth(booth, maxHeight) }}
      // (A 10 px gap: each half's 5 px halo side by side, touching, never overlapping: #30 P25.)
      className="relative mx-auto grid grid-cols-2 gap-[10px]"
    >
      {tiles({ fill: true })}
      {children}
    </div>
  );
}

/**
 * One photo of both of you, as it'll be: one frame split down the middle (your half on your side). Your half is
 * your photo; your partner's is their real one once their browser has sent it (#18), else the preview from what
 * you saw of them.
 */
export function PhotoPair({
  photo,
  left,
  you,
  index,
  partnerName,
}: {
  photo: LocalPhoto | undefined;
  left: Role;
  you: Role;
  index: number;
  partnerName: string;
}) {
  const half = (who: "you" | "partner") => {
    const url = who === "you" ? photo?.url : photo?.partnerUrl;
    const name =
      who === "you"
        ? `Photo ${index + 1}, your half`
        : `Photo ${index + 1}, ${partnerName || "your partner"}'s half${photo?.partnerFull ? "" : " (preview)"}`;
    return (
      <span
        key={who}
        data-testid={who === "you" ? "your-half" : "partner-half"}
        className={`relative block overflow-hidden ${who === "you" ? "bg-ink/10" : "bg-ink/5"}`}
      >
        {url ? (
          // (#42 P5: the image doesn't start a drag of its own: on Pick the button around it does, to move it.)
          // eslint-disable-next-line @next/next/no-img-element -- a local blob: URL, nothing to optimise
          <img
            src={url}
            alt={name}
            draggable={false}
            className="absolute inset-0 size-full object-cover"
          />
        ) : (
          photo && (
            <span className="grid size-full place-items-center p-1 text-center text-[0.6rem] text-ink-soft">
              Not taken
            </span>
          )
        )}
      </span>
    );
  };
  // (Spans, not divs: on Pick this sits inside a button, which may only hold inline content: #42 P15.)
  return (
    <span className="grid size-full grid-cols-2">
      {left === you ? [half("you"), half("partner")] : [half("partner"), half("you")]}
    </span>
  );
}

/** The numbered slots, one per photo, filling up as they're taken, all in one row (#17 P5, P7, P16). */
export function PhotoSlots({
  booth,
  photos,
  you,
  partnerName = "",
  selected = null,
  onSelect,
  column = false,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  you: Role;
  partnerName?: string;
  /** A column (beside the cameras, #30 P25) from 1024 px wide; a row under them below that. */
  column?: boolean;
  /** The photo shown big (click a photo to see it; again to close it). */
  selected?: number | null;
  onSelect?: (index: number) => void;
}) {
  const count = photoCount(booth.layout);
  const aspect = LAYOUTS.find((l) => l.id === booth.layout)!.photoAspect;
  return (
    <ol
      aria-label="Photos"
      className={`mt-3 flex flex-nowrap justify-center gap-2 ${column ? `lg:mt-0 lg:grid lg:justify-start ${count > 4 ? "lg:w-[17rem] lg:grid-cols-2" : "lg:w-[12rem] lg:grid-cols-1"}` : ""}`}
    >
      {Array.from({ length: count }, (_, i) => {
        const mine = photos.get(i);
        const left = booth.shoot.photos[i] ?? mine?.left;
        return (
          <li
            key={i}
            style={{ aspectRatio: String(aspect) }}
            // Shares the row (6 photos still fit in one), up to a comfortable size.
            className={`min-w-0 max-w-40 flex-1 overflow-hidden rounded-xl ${column ? "lg:w-full lg:max-w-none" : ""} ${
              left
                ? // (The photo shown big: a gold ring round it, like a pick you share; #32 round 4.)
                  selected === i && onSelect
                  ? "shadow-[0_0_0_3px_var(--primary-edge)]"
                  : "shadow-[0_0_0_2px_var(--border)]"
                : "grid place-items-center border-2 border-dashed border-edge bg-muted text-sm text-ink-soft"
            }`}
          >
            {left && onSelect ? (
              <button
                type="button"
                aria-label={`See photo ${i + 1} bigger`}
                aria-pressed={selected === i}
                className="shrink block size-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={() => onSelect(i)}
              >
                <PhotoPair photo={mine} left={left} you={you} index={i} partnerName={partnerName} />
              </button>
            ) : left ? (
              <PhotoPair photo={mine} left={left} you={you} index={i} partnerName={partnerName} />
            ) : (
              i + 1
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A photo you clicked, shown as big as the cameras (#17 P16). */
export function BigPhoto({
  booth,
  photos,
  index,
  you,
  partnerName,
  width,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  index: number;
  you: Role;
  partnerName: string;
  width: string;
}) {
  const aspect = LAYOUTS.find((l) => l.id === booth.layout)!.photoAspect;
  const left = booth.shoot.photos[index] ?? photos.get(index)?.left ?? booth.left;
  return (
    <div
      data-testid="photo-big"
      className="overflow-hidden rounded-2xl shadow-[0_0_0_2px_var(--border)]"
      style={{ width, aspectRatio: String(aspect) }}
    >
      <PhotoPair
        photo={photos.get(index)}
        left={left}
        you={you}
        index={index}
        partnerName={partnerName}
      />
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

/** The Get ready settings in one row: the timer (click to cycle) and 1 by 1 (#17 P6). */
export function ShootSettingsBar({
  booth,
  onChange,
}: {
  booth: BoothState;
  onChange: (s: ShootSettings) => void;
}) {
  const { timer, oneByOne } = booth.shoot;
  const settings = { timer, oneByOne };
  const tile =
    "press shrink pick-pill flex w-16 shrink-0 flex-col items-center gap-0.5 rounded-2xl px-1 py-1.5 text-xs font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring";
  // (On: a gold ring, like a pick you share, not a yellow fill: #32 round 4.)
  const selected = "bg-card text-foreground";
  const unselected = "bg-card text-ink-soft hover:bg-secondary";
  return (
    <div data-testid="settings-row" className="flex flex-nowrap justify-center gap-1.5">
      {/* The timer: click to cycle 3 → 5 → 10, in either mode (1 by 1: after you both press Snap). */}
      <button
        type="button"
        data-testid="timer"
        aria-label={`Timer: ${timer} seconds`}
        title={
          oneByOne
            ? `${timer} seconds after you both press Snap`
            : `${timer} seconds between photos`
        }
        className={`${tile} ${unselected}`}
        onClick={() => onChange({ ...settings, timer: nextTimer(timer) })}
      >
        <Timer aria-hidden className="size-5" />
        {timer}s
      </button>
      <button
        type="button"
        aria-pressed={oneByOne}
        data-mine={oneByOne || undefined}
        data-theirs={oneByOne || undefined}
        className={`${tile} ${oneByOne ? selected : unselected}`}
        onClick={() => onChange({ ...settings, oneByOne: !oneByOne })}
      >
        <Pointer aria-hidden className="size-5" />1 by 1
      </button>
    </div>
  );
}

/**
 * One sweep from full to empty over the whole countdown (#32 P22): started where the countdown is when it
 * appears, then left to the browser (no restart every second). The countdown is game time; the animation runs in
 * real time (#85 P16: the same at real speed).
 */
function DrainingBar({ msLeft, totalMs }: { msLeft: number; totalMs: number }) {
  const [start] = useState(() => ({
    left: realMs(Math.min(msLeft, totalMs)),
    total: realMs(totalMs),
  }));
  return (
    <div
      className="countdown-drain h-full origin-left bg-primary"
      style={{
        animationDuration: `${start.total}ms`,
        animationDelay: `${start.left - start.total}ms`,
      }}
    />
  );
}

/** Over the cameras: the 3 / 2 / 1, and the flash (#17 P11, P14). */
export function CountdownOverlay({
  secondsLeft,
  msLeft = null,
  totalMs = 0,
  photoAt = null,
  flash,
}: {
  secondsLeft: number | null;
  /** Exactly how long until the photo, and the whole countdown: the bar drains once, smoothly (#32 P22). */
  msLeft?: number | null;
  totalMs?: number;
  /** The photo this countdown is for (a new bar for each photo). */
  photoAt?: number | null;
  flash: number | null;
}) {
  const reduced = usePrefersReducedMotion();
  return (
    <>
      {secondsLeft !== null && secondsLeft > 0 && (
        // A yellow bar along the top that drains each second (#30 P26); with reduced motion it just steps.
        <div
          data-testid="countdown-bar"
          aria-hidden
          className="pointer-events-none absolute inset-x-0 -top-6 z-20 h-1.5 overflow-hidden rounded-full bg-secondary"
        >
          {reduced || msLeft === null || totalMs <= 0 ? (
            <div className="h-full bg-primary" />
          ) : (
            <DrainingBar key={photoAt ?? 0} msLeft={msLeft} totalMs={totalMs} />
          )}
        </div>
      )}
      {secondsLeft !== null && secondsLeft <= 3 && secondsLeft > 0 && (
        // A medium, see-through number: an outline, so you still see yourselves (#30 P26), with nothing inside it
        // (#36 P2: see .countdown-clean).
        <>
          <svg aria-hidden width="0" height="0" className="absolute">
            <filter id="countdown-outline">
              <feMorphology in="SourceAlpha" operator="dilate" radius="3" result="grown" />
              <feComposite in="grown" in2="SourceAlpha" operator="out" result="ring" />
              <feFlood floodColor="white" floodOpacity="0.92" />
              <feComposite in2="ring" operator="in" />
              <feDropShadow dx="0" dy="2" stdDeviation="5" floodOpacity="0.2" />
            </filter>
          </svg>
          <div
            data-testid="countdown"
            aria-hidden
            className="countdown-clean pointer-events-none absolute inset-0 z-20 grid place-items-center font-black"
          >
            {secondsLeft}
          </div>
        </>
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
