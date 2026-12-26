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
import { useEffect, useRef, useState, type DragEvent, type ReactNode, type Ref } from "react";
import { ReadyBox } from "./LayoutStep";
import { StepColumns, noSave } from "./StepColumns";
import type { PartnerHas } from "./photoExchange";
import { PhotoPair, type LocalPhoto } from "./ShootStep";

/**
 * Pick (#18): your card, in the layout's shape, with its empty numbered slots, and all the photos you took. Drag
 * a photo into a slot (or click it, then the slot; or Tab and Enter); one card for you both, the room decides.
 * Both press Next when every slot is filled and its photos have arrived at full quality.
 */

/** The shots per row on Pick's left column (#18 P5). */
// (Two to a row since #32 round 4: bigger photos, in the height beside the card.)
const PER_ROW: Record<LayoutId, number> = { "4-cut": 2, "2-cut": 2, grid: 2, polaroid: 2 };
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
  const { border, gap, band, text } = CARD_FRAME[layoutId];
  const across = layout.orientation === "sideways" ? 2 : 1;
  const down = layout.shots / across;
  const photoWidth = (1 - 2 * border - (across - 1) * gap) / across;
  const ratio = border + (down * photoWidth) / layout.photoAspect + (down - 1) * gap + band;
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
    gap,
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

/**
 * What's here of photo `i`, and whether it can still arrive (#18 P3, P5). `linkDown` (#48 P7): the video between
 * you has dropped or failed, so nothing more can arrive for now: what's missing shows as lost (it comes back if the
 * photos arrive after all).
 */
export function photoStatus(
  photo: LocalPhoto | undefined,
  i: number,
  partnerHas: PartnerHas | null,
  linkDown = false,
): PhotoStatus {
  const mine = !!photo?.you || !!photo?.url;
  const theirs = !!photo?.partnerFull;
  const lost = partnerHas
    ? (!mine && !partnerHas.theirs.has(i)) || (!theirs && !partnerHas.mine.has(i))
    : linkDown && (!mine || !theirs);
  return { shown: mine || !!photo?.partnerUrl, whole: mine && theirs, lost };
}

/** #84: how long a move into an empty slot is remembered while the room's answer is on its way. */
const PENDING_MS = 2_000;

export function PickStep({
  booth,
  photos,
  you,
  partnerName,
  partnerHas,
  linkDown = false,
  headingRef,
  onMove,
  onReady,
  changes,
  cameras,
  colours,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  you: Role;
  partnerName: string;
  partnerHas: PartnerHas | null;
  /** #48 P7: the video between you is down (dropped or failed): missing photos show as lost. */
  linkDown?: boolean;
  headingRef: Ref<HTMLHeadingElement>;
  /** Put `photo` in `slot` (null: take it off), naming what you saw there. */
  onMove: (slot: number, photo: number | null, was: number | null) => void;
  onReady: (ready: boolean) => void;
  changes: ReactNode;
  /** Your cameras, small (you still see and hear each other while choosing). */
  cameras: ReactNode;
  /** Each seat's colour, for the dot of who placed each photo (#30 P35). */
  colours?: { host: string; guest: string };
}) {
  const layout = LAYOUTS.find((l) => l.id === booth.layout)!;
  const count = photoCount(booth.layout);
  const [selected, setSelected] = useState<Held | null>(null);
  const dragging = useRef<Held | null>(null);
  const who = partnerName || "Your partner";
  const status = (i: number) => photoStatus(photos.get(i), i, partnerHas, linkDown);
  const canPick = (i: number) => status(i).shown && !status(i).lost;

  // #84: photos you've just put in an empty slot, until the room's answer shows them (or someone else's photo there),
  // or at most 2 s. A second click before that answer went to the same "earliest empty" slot, and the room, which
  // keeps the first move to a slot, dropped it.
  const pending = useRef(new Map<number, number>()); // (slot → photo)
  useEffect(() => {
    for (const slot of [...pending.current.keys()])
      if ((booth.pick[slot] ?? null) !== null) pending.current.delete(slot);
  }, [booth.pick]);
  const put = (slot: number, photo: number | null) => {
    const was = booth.pick[slot] ?? null;
    if (was === photo) return;
    if (was === null && photo !== null) {
      pending.current.set(slot, photo);
      setTimeout(() => {
        if (pending.current.get(slot) === photo) pending.current.delete(slot);
      }, PENDING_MS);
    }
    onMove(slot, photo, was);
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
    const waiting = [...pending.current.values()].includes(i);
    if (waiting) return; // (already on its way to the card)
    const at = booth.pick.indexOf(i);
    const empty = booth.pick.findIndex((p, slot) => p === null && !pending.current.has(slot));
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
    // (The photos to Next, and Next to its line, the same 11 px apart: #32.)
    <div className="ready-box -mt-[11px] flex flex-col items-center gap-1">
      <ReadyBox
        you={you}
        ready={booth.ready}
        partnerName={partnerName}
        onReady={onReady}
        gap="gap-4"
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
    <div className="mt-2">
      {changes}
      <StepColumns
        cameras={cameras}
        ratio={geo.ratio}
        card={
          <>
            {/* At its real proportions: a thin border and gaps, a short band (plain: the look comes with Style). */}
            <div
              data-testid="pick-card"
              {...noSave}
              className="bg-white shadow-[0_0_0_2px_var(--border),0_24px_40px_-24px_rgb(0_0_0/0.45)] select-none dark:bg-neutral-900"
              style={{ padding: `${cqw(geo.border)} ${cqw(geo.border)} 0` }}
            >
              <ol
                aria-label="Your card"
                className={`grid ${layout.orientation === "sideways" ? "grid-cols-2" : "grid-cols-1"}`}
                style={{ gap: cqw(geo.gap) }}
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
                      className={`shrink block size-full overflow-hidden ${
                        // The card is white paper in both themes: an empty slot is a grey dashed box (#30 P28).
                        photo === null
                          ? "grid place-items-center border-2 border-dashed border-neutral-400 bg-neutral-200 text-sm text-neutral-600 dark:border-neutral-600 dark:bg-neutral-800 dark:text-neutral-300"
                          : "bg-neutral-200 dark:bg-neutral-800"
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
                    {photo !== null && booth.pickBy?.[slot] && (
                      // Who put it here (#30 P35).
                      <span
                        data-placed-by={booth.pickBy[slot]!}
                        aria-hidden
                        className="absolute top-1.5 left-1.5 size-4 rounded-full ring-2 ring-white"
                        style={{
                          background: colours?.[booth.pickBy[slot]!] ?? "var(--muted-foreground)",
                        }}
                      />
                    )}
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
          </>
        }
        side={
          <>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="text-[28px] leading-tight font-black tracking-tight outline-none"
            >
              Pick your photos
            </h2>
            {/* All the photos; drop one from the card here to take it off. */}
            <ol
              aria-label="Your photos"
              onDragOver={allowDrop}
              onDrop={dropOnPhotos}
              className={`grid min-h-0 content-start gap-3 overflow-y-auto p-1.5 ${PER_ROW_CLASS[geo.perRow]}`}
            >
              {Array.from({ length: count }, (_, i) => {
                const s = status(i);
                const onCard = booth.pick.includes(i);
                const slot = booth.pick.indexOf(i);
                const pickable = s.shown && !s.lost;
                return (
                  <li key={i} className="flex flex-col gap-1">
                    <button
                      type="button"
                      // (#42 P7: what it is, for screen readers.)
                      aria-label={`Photo ${i + 1}${
                        s.lost
                          ? ", lost"
                          : onCard
                            ? `, in slot ${slot + 1}`
                            : !s.whole
                              ? ", still arriving"
                              : ""
                      }`}
                      aria-pressed={selected?.photo === i && selected.from === null}
                      disabled={!pickable}
                      draggable={pickable}
                      onDragStart={(e) => startDrag(e, { photo: i, from: null })}
                      onClick={() => onPhoto(i)}
                      className={`shrink relative block w-full overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring ${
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
                      {onCard && booth.pickBy[slot] && (
                        // Who placed it, as on the card (#32 P26).
                        <span
                          data-placed-by={booth.pickBy[slot]!}
                          aria-hidden
                          className="absolute top-1.5 left-1.5 size-3.5 rounded-full ring-2 ring-white"
                          style={{
                            background: colours?.[booth.pickBy[slot]!] ?? "var(--muted-foreground)",
                          }}
                        />
                      )}
                      {(onCard || (!s.whole && !s.lost)) && (
                        <span className="absolute bottom-1 left-1 rounded-sm bg-paper/90 px-1.5 text-[0.65rem] font-semibold text-ink">
                          {/* Which slot it's in (#32 P26). */}
                          {onCard ? `${slot + 1}/${booth.pick.length}` : "Sending…"}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
            {next}
          </>
        }
      />
    </div>
  );
}
