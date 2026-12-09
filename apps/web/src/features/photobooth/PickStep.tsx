"use client";

import {
  CARD_FRAME,
  LAYOUTS,
  cardFull,
  photoCount,
  type BoothState,
  type LayoutId,
  type Role,
} from "@magnolia/shared";
import { X } from "lucide-react";
import { useRef, useState, type DragEvent, type ReactNode, type Ref } from "react";
import { ReadyBox } from "./LayoutStep";
import type { PartnerHas } from "./photoExchange";
import { PhotoPair, type LocalPhoto } from "./ShootStep";

/**
 * Pick (#18): your card, in the layout's shape, with its empty numbered slots, and all the photos you took. Drag
 * a photo into a slot (or click it, then the slot; or Tab and Enter); one card for you both, the room decides.
 * Both press Next when every slot is filled and its photos have arrived at full quality.
 */

/** The shots per row on Pick's left column (#18 P5). */
const PER_ROW: Record<LayoutId, number> = { "4-cut": 3, "2-cut": 2, grid: 3, polaroid: 3 };
export const PER_ROW_CLASS: Record<number, string> = { 2: "grid-cols-2", 3: "grid-cols-3" };
const COLUMN_GAP = 24;
/**
 * Per layout (#18 P5, #19 P12): the tall 4 cut's Next goes at the bottom of the left column, so the strip can use
 * the screen's height; the wide Grid's card takes at most this share of the width.
 */
const ROOM: Partial<Record<LayoutId, { nextInLeft?: boolean; share?: number }>> = {
  "4-cut": { nextInLeft: true },
  grid: { share: 0.55 },
};

/**
 * The cameras' width on Pick, Style and Done: the same for every layout (#19 P12), about a third of the width,
 * and at most a third of the screen's height tall.
 */
export const SIDE_CAMERAS_WIDTH = "min(34cqw, calc(33vh * 16 / 9))";

/**
 * The screen's geometry on Pick, Style and Done (#18 P5, #19 P12): the card's height ÷ width, and CSS for the
 * cameras' width (`--cam-w`, the same for every layout), the card's height (`--hc`: as big as the screen's
 * height and the width left beside the cameras allow) and the card's width (`--card-w`). The left column is as
 * tall as the card: the cameras, then the shots, styles or Download filling the rest.
 */
export function pickGeometry(layoutId: LayoutId) {
  const layout = LAYOUTS.find((l) => l.id === layoutId)!;
  const { border, band, text } = CARD_FRAME[layoutId];
  const across = layout.orientation === "sideways" ? 2 : 1;
  const down = layout.shots / across;
  const photoWidth = (1 - (across + 1) * border) / across;
  const ratio = border + (down * photoWidth) / layout.photoAspect + (down - 1) * border + band;
  const { nextInLeft = false, share } = ROOM[layoutId] ?? {};
  const bounds = [
    // The screen's height, less the steps and the title (and Next, when it's below).
    `calc(100vh - ${nextInLeft ? 12.75 : 18}rem)`,
    // The width beside the cameras.
    `calc((100cqw - var(--cam-w) - ${COLUMN_GAP}px) * ${ratio})`,
    ...(share ? [`calc(100cqw * ${share * ratio})`] : []),
  ];
  return {
    ratio,
    perRow: PER_ROW[layoutId],
    border,
    band,
    text,
    nextInLeft,
    vars: {
      ["--cam-w" as string]: SIDE_CAMERAS_WIDTH,
      ["--hc" as string]: `min(${bounds.join(", ")})`,
      ["--card-w" as string]: `calc(var(--hc) / ${ratio})`,
    },
  };
}

/** Where a photo is: on the card (from a slot) or in the photos (null). */
type Held = { photo: number; from: number | null };

export interface PhotoStatus {
  /** Something to show (your half, or theirs). */
  shown: boolean;
  /** Both halves are here at full quality. */
  whole: boolean;
  /** One half is in neither browser any more. */
  lost: boolean;
}

/** What's here of photo `i`, and whether it can still arrive (#18 P3, P5). */
export function photoStatus(
  photo: LocalPhoto | undefined,
  i: number,
  partnerHas: PartnerHas | null,
): PhotoStatus {
  const mine = !!photo?.you || !!photo?.url;
  const theirs = !!photo?.partnerFull;
  const lost =
    !!partnerHas && ((!mine && !partnerHas.theirs.has(i)) || (!theirs && !partnerHas.mine.has(i)));
  return { shown: mine || !!photo?.partnerUrl, whole: mine && theirs, lost };
}

export function PickStep({
  booth,
  photos,
  you,
  partnerName,
  partnerHas,
  headingRef,
  onMove,
  onReady,
  changes,
  cameras,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  you: Role;
  partnerName: string;
  partnerHas: PartnerHas | null;
  headingRef: Ref<HTMLHeadingElement>;
  /** Put `photo` in `slot` (null: take it off), naming what you saw there. */
  onMove: (slot: number, photo: number | null, was: number | null) => void;
  onReady: (ready: boolean) => void;
  changes: ReactNode;
  /** Your cameras, small (you still see and hear each other while choosing). */
  cameras: ReactNode;
}) {
  const layout = LAYOUTS.find((l) => l.id === booth.layout)!;
  const count = photoCount(booth.layout);
  const [selected, setSelected] = useState<Held | null>(null);
  const dragging = useRef<Held | null>(null);
  const who = partnerName || "Your partner";
  const status = (i: number) => photoStatus(photos.get(i), i, partnerHas);
  const canPick = (i: number) => status(i).shown && !status(i).lost;

  const put = (slot: number, photo: number | null) => {
    const was = booth.pick[slot] ?? null;
    if (was !== photo) onMove(slot, photo, was);
  };
  const onSlot = (slot: number) => {
    const here = booth.pick[slot] ?? null;
    if (selected) {
      put(slot, selected.photo);
      setSelected(null);
    } else if (here !== null) {
      setSelected({ photo: here, from: slot }); // (then another slot: they swap)
    }
  };
  const onPhoto = (i: number) => {
    if (selected?.photo === i) return setSelected(null);
    const at = booth.pick.indexOf(i);
    const empty = booth.pick.indexOf(null);
    if (at === -1 && empty !== -1) {
      put(empty, i); // (the earliest empty slot)
      setSelected(null);
      return;
    }
    if (at === -1 && booth.pick.length === 1) {
      put(0, i); // (one slot, the Polaroid: nothing to choose)
      setSelected(null);
      return;
    }
    // A full card: pick the slot it replaces. Already on the card: pick where it moves.
    setSelected({ photo: i, from: at === -1 ? null : at });
  };
  const startDrag = (e: DragEvent, held: Held) => {
    if (!canPick(held.photo)) {
      e.preventDefault();
      return;
    }
    dragging.current = held;
    e.dataTransfer?.setData("text/plain", String(held.photo));
    if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
  };
  const allowDrop = (e: DragEvent) => {
    if (dragging.current) e.preventDefault();
  };
  const dropOnSlot = (e: DragEvent, slot: number) => {
    e.preventDefault();
    const held = dragging.current;
    dragging.current = null;
    if (held) put(slot, held.photo);
  };
  const dropOnPhotos = (e: DragEvent) => {
    e.preventDefault();
    const held = dragging.current;
    dragging.current = null;
    if (held && held.from !== null) put(held.from, null);
  };

  // Next: every slot filled, and every photo on it here at full quality (#18 P8).
  const missing = booth.pick.find((p): p is number => p !== null && !status(p).whole);
  const full = cardFull(booth);

  // The card first, as big as the screen allows; the cameras and the shots beside it (#18 P5).
  const geo = pickGeometry(booth.layout);
  const cqw = (f: number) => `${(f * 100).toFixed(2)}cqw`;
  // Next (both of you), and what it's waiting for: below everything (#19 P12).
  const next = (
    <div className="mt-4 flex flex-col items-center gap-1">
      <ReadyBox
        you={you}
        ready={booth.ready}
        partnerName={partnerName}
        onReady={onReady}
        label="Next"
        disabled={!full || missing !== undefined}
      />
      {full && missing !== undefined && !booth.ready[you] && (
        <p className="text-sm text-ink-soft">
          Waiting for {who}&apos;s photo {missing + 1}…
        </p>
      )}
    </div>
  );

  return (
    <div className="mt-4">
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="text-center text-2xl font-black tracking-tight outline-none"
      >
        Pick your photos
      </h2>
      {changes}
      <div className="mt-3 [container-type:inline-size]">
        <div
          className="grid gap-6 lg:grid-cols-[var(--cam-w)_var(--card-w)] lg:items-start lg:justify-center"
          style={geo.vars}
        >
          {/* As tall as the card: the cameras, then the shots (scrolling if a small screen can't fit them). */}
          <div data-testid="pick-left" className="flex min-h-0 flex-col gap-3 lg:h-[var(--hc)]">
            {/* In the photo's shape, the halves joined, as on the shoot screen. */}
            <section
              aria-label="Booth"
              className="relative mx-auto grid w-full shrink-0 grid-cols-2 gap-[10px] p-[5px]"
              style={{ aspectRatio: "16 / 9", width: "100%" }}
            >
              {cameras}
            </section>
            {/* All the photos; drop one from the card here to take it off. */}
            <ol
              aria-label="Your photos"
              onDragOver={allowDrop}
              onDrop={dropOnPhotos}
              className={`grid min-h-0 content-start gap-3 overflow-y-auto ${PER_ROW_CLASS[geo.perRow]}`}
            >
              {Array.from({ length: count }, (_, i) => {
                const s = status(i);
                const onCard = booth.pick.includes(i);
                const pickable = s.shown && !s.lost;
                return (
                  <li key={i} className="flex flex-col gap-1">
                    <button
                      type="button"
                      aria-label={`Photo ${i + 1}`}
                      aria-pressed={selected?.photo === i && selected.from === null}
                      disabled={!pickable}
                      draggable={pickable}
                      onDragStart={(e) => startDrag(e, { photo: i, from: null })}
                      onClick={() => onPhoto(i)}
                      className={`relative block w-full overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                        selected?.photo === i && selected.from === null
                          ? "shadow-[0_0_0_3px_var(--primary-edge)]"
                          : "shadow-[0_0_0_2px_var(--border)]"
                      } ${onCard ? "opacity-60" : ""} disabled:cursor-not-allowed`}
                      style={{ aspectRatio: String(layout.photoAspect) }}
                    >
                      {s.lost ? (
                        <span className="grid size-full place-items-center p-2 text-center text-xs text-ink-soft">
                          This photo was lost
                        </span>
                      ) : (
                        <PhotoPair
                          photo={photos.get(i)}
                          left={booth.shoot.photos[i] ?? booth.left}
                          you={you}
                          index={i}
                          partnerName={partnerName}
                        />
                      )}
                      {(onCard || (!s.whole && !s.lost)) && (
                        <span className="absolute bottom-1 left-1 rounded-sm bg-paper/90 px-1.5 text-[0.65rem] font-semibold text-ink">
                          {onCard ? "On the card" : "Sending…"}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
            {geo.nextInLeft && <div className="mt-auto">{next}</div>}
          </div>
          {/* The main thing: the card, where the menu is on Layout (on a phone, first). */}
          <div
            className="order-first mx-auto w-full max-w-[var(--card-max)] [container-type:inline-size] lg:order-none lg:max-w-none"
            style={{ ["--card-max" as string]: `calc(65vh / ${geo.ratio})` }}
          >
            {/* At its real proportions: a thin border and gaps, a short band (plain: the look comes with Style). */}
            <div
              data-testid="pick-card"
              className="bg-white shadow-[0_0_0_2px_var(--border),0_24px_40px_-24px_rgb(0_0_0/0.45)]"
              style={{ padding: `${cqw(geo.border)} ${cqw(geo.border)} 0` }}
            >
              <ol
                aria-label="Your card"
                className={`grid ${layout.orientation === "sideways" ? "grid-cols-2" : "grid-cols-1"}`}
                style={{ gap: cqw(geo.border) }}
              >
                {booth.pick.map((photo, slot) => (
                  <li
                    key={slot}
                    className="relative"
                    style={{ aspectRatio: String(layout.photoAspect) }}
                  >
                    <button
                      type="button"
                      aria-label={
                        photo === null
                          ? `Slot ${slot + 1}, empty`
                          : `Slot ${slot + 1}: photo ${photo + 1}`
                      }
                      aria-pressed={selected?.from === slot}
                      draggable={photo !== null}
                      onDragStart={(e) => photo !== null && startDrag(e, { photo, from: slot })}
                      onDragOver={allowDrop}
                      onDrop={(e) => dropOnSlot(e, slot)}
                      onClick={() => onSlot(slot)}
                      className={`block size-full overflow-hidden ${
                        // The card is white paper in both themes: an empty slot is a grey dashed box (#30 P28).
                        photo === null
                          ? "grid place-items-center border-2 border-dashed border-neutral-400 bg-neutral-200 text-sm text-neutral-600"
                          : "bg-neutral-200"
                      } ${selected?.from === slot ? "outline-3 outline-offset-1 outline-blue" : ""}`}
                    >
                      {photo === null ? (
                        <span className="flex flex-col items-center gap-0.5">
                          <span>{slot + 1}</span>
                          <span className="text-xs">Click or drag a photo here</span>
                        </span>
                      ) : (
                        <PhotoPair
                          photo={photos.get(photo)}
                          left={booth.shoot.photos[photo] ?? booth.left}
                          you={you}
                          index={photo}
                          partnerName={partnerName}
                        />
                      )}
                    </button>
                    {photo !== null && (
                      <button
                        type="button"
                        aria-label={`Take photo ${photo + 1} off the card`}
                        className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-on-video text-on-video-foreground shadow"
                        onClick={() => put(slot, null)}
                      >
                        <X aria-hidden className="size-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              {/* The band, empty: Magnolia and the date first appear on Style (#19 P13). */}
              <div data-testid="card-band" style={{ height: cqw(geo.band) }} />
            </div>
          </div>
        </div>
      </div>
      {!geo.nextInLeft && next}
    </div>
  );
}
