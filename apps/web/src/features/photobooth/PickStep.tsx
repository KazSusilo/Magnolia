"use client";

import {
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

/**
 * How each card is drawn (#18 P5): its border and the gaps between photos (`border`) and the band at the bottom for
 * Magnolia and the date (`band`, its text `text`), as fractions of the card's width, like a real one. And the screen: the shots per
 * row on the left (`perRow`), the left column's height for a card's height (`left`: under 1, the card is taller),
 * and, for a wide card, the most of the width it takes (`share`).
 */
const CARD_LOOK: Record<
  LayoutId,
  {
    border: number;
    band: number;
    text: number;
    perRow: number;
    left: number;
    /** The cameras' width, as a share of the left column's (smaller: bigger shots). */
    cameras?: number;
    share?: number;
    nextInLeft?: boolean;
  }
> = {
  // (The strip is tall: Next goes under the shots, so the strip can use the height Next took below.)
  "4-cut": {
    border: 0.035,
    band: 0.13,
    text: 0.065,
    perRow: 3,
    left: 1,
    cameras: 0.75,
    nextInLeft: true,
  },
  "2-cut": { border: 0.035, band: 0.1, text: 0.045, perRow: 2, left: 1 },
  grid: { border: 0.025, band: 0.06, text: 0.028, perRow: 3, left: 1, cameras: 0.75, share: 0.55 },
  polaroid: { border: 0.04, band: 0.13, text: 0.04, perRow: 3, left: 1 },
};
const PER_ROW_CLASS: Record<number, string> = { 2: "grid-cols-2", 3: "grid-cols-3" };
/** The gaps on the left (between the cameras and the shots), and between the two columns (px). */
const GAP = 12;
/** Next and its line under it, at the bottom of the left column (px). */
const NEXT_HEIGHT = 88;
const COLUMN_GAP = 24;

/**
 * The screen's geometry (#18 P5): the card's height ÷ width, and CSS for the card's height (`--hc`) and the two
 * columns' widths. The card is sized first, as big as the screen's height and width allow; the left column (the
 * cameras at 16:9, then the shots at 16:9) is `left` × its height. Everything is linear in the widths:
 * left height = a × left width + b.
 */
export function pickGeometry(layoutId: LayoutId, photoCount: number) {
  const layout = LAYOUTS.find((l) => l.id === layoutId)!;
  const {
    border,
    band,
    text,
    perRow,
    left,
    share,
    cameras = 1,
    nextInLeft = false,
  } = CARD_LOOK[layoutId];
  const across = layout.orientation === "sideways" ? 2 : 1;
  const down = layout.shots / across;
  const photoWidth = (1 - (across + 1) * border) / across;
  const ratio = border + (down * photoWidth) / layout.photoAspect + (down - 1) * border + band;
  const rows = Math.ceil(photoCount / perRow);
  const a = (cameras * 9) / 16 + (9 * rows) / (16 * perRow);
  const b =
    GAP +
    (rows - 1) * GAP -
    (9 * rows * (perRow - 1) * GAP) / (16 * perRow) +
    (nextInLeft ? GAP + NEXT_HEIGHT : 0);
  const bounds = [
    // The screen's height (the steps, the title and Next above and below).
    `calc((100vh - ${nextInLeft ? 10.5 : 13.5}rem) / ${Math.max(1, left)})`,
    // The width: left column + gap + card.
    `calc((100cqw - ${COLUMN_GAP}px + ${b / a}px) / ${left / a + 1 / ratio})`,
    ...(share ? [`calc(${share * ratio} * 100cqw)`] : []),
  ];
  return {
    ratio,
    perRow,
    border,
    band,
    text,
    cameras,
    nextInLeft,
    cardHeight: `min(${bounds.join(", ")})`,
    leftWidth: `calc((${left} * var(--hc) - ${b}px) / ${a})`,
    cardWidth: `calc(var(--hc) / ${ratio})`,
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
  const geo = pickGeometry(booth.layout, count);
  const cqw = (f: number) => `${(f * 100).toFixed(2)}cqw`;
  const today = new Date().toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

  // Next (both of you), and what it's waiting for. In the left column, its line goes above the button, so the
  // button ends level with the card.
  const next = (inLeft: boolean) => (
    <div
      className={`flex items-center gap-1 ${
        inLeft
          ? "flex-col-reverse justify-start lg:h-[88px] [&>div]:flex-col-reverse"
          : "mt-4 flex-col"
      }`}
    >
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
      <h2 ref={headingRef} tabIndex={-1} className="text-center font-hand text-2xl outline-none">
        Pick your photos
      </h2>
      {changes}
      <div className="mt-3 [container-type:inline-size]">
        <div
          className="grid gap-6 lg:grid-cols-[var(--left-w)_var(--card-w)] lg:items-center lg:justify-center"
          style={{
            ["--hc" as string]: geo.cardHeight,
            ["--left-w" as string]: geo.leftWidth,
            ["--card-w" as string]: geo.cardWidth,
          }}
        >
          <div data-testid="pick-left" className="flex flex-col gap-3">
            {/* In the photo's shape, the halves joined, as on the shoot screen. */}
            <section
              aria-label="Booth"
              className="relative mx-auto grid grid-cols-2 overflow-hidden rounded-md"
              style={{ aspectRatio: "16 / 9", width: `${geo.cameras * 100}%` }}
            >
              {cameras}
            </section>
            {/* All the photos; drop one from the card here to take it off. */}
            <ol
              aria-label="Your photos"
              onDragOver={allowDrop}
              onDrop={dropOnPhotos}
              className={`grid gap-3 ${PER_ROW_CLASS[geo.perRow]}`}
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
                      className={`relative block w-full overflow-hidden rounded-md border-2 ${
                        selected?.photo === i && selected.from === null
                          ? "border-blue outline-2 outline-offset-2 outline-blue"
                          : "border-ink"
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
            {geo.nextInLeft && next(true)}
          </div>
          {/* The main thing: the card, where the menu is on Layout (on a phone, first). */}
          <div
            className="order-first mx-auto w-full max-w-[var(--card-max)] [container-type:inline-size] lg:order-none lg:max-w-none"
            style={{ ["--card-max" as string]: `calc(65vh / ${geo.ratio})` }}
          >
            {/* At its real proportions: a thin border and gaps, a short band (plain: the look comes with Style). */}
            <div
              data-testid="pick-card"
              className="rounded-sm border-2 border-ink bg-paper shadow-[3px_3px_0_0_var(--color-ink)]"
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
                        photo === null
                          ? "grid place-items-center bg-ink/8 text-sm text-ink-soft"
                          : "bg-ink/8"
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
                        className="absolute top-1 right-1 grid size-6 place-items-center rounded-full border-[1.5px] border-ink bg-paper"
                        onClick={() => put(slot, null)}
                      >
                        <X aria-hidden className="size-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ol>
              {/* Magnolia bottom left, the date bottom right. */}
              <div
                data-testid="card-band"
                className="flex items-center justify-between text-ink"
                style={{ height: cqw(geo.band), lineHeight: 1 }}
              >
                <span className="font-hand font-bold" style={{ fontSize: cqw(geo.text) }}>
                  Magnolia
                </span>
                <span style={{ fontSize: cqw(geo.text * 0.72) }}>{today}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      {!geo.nextInLeft && next(false)}
    </div>
  );
}
