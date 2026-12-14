"use client";

import { DateFeedback } from "./DateFeedback";
import { getBooth, track } from "@/lib/analytics";
import {
  CARD_FRAME,
  FRAMES,
  FRAME_NAMES,
  LAYOUTS,
  colourOf,
  cardFileName,
  formatCardDate,
  frameLook,
  localCardDate,
  type BoothState,
  type Frame,
  type LayoutId,
  type Role,
} from "@magnolia/shared";
import { useRef, useState, type ReactNode, type Ref } from "react";
import { button } from "@/components/ui/styles";
import { makeCardInBrowser, saveFileInBrowser, type CardRequest } from "./cardImage";
import { ReadyBox, differNote } from "./LayoutStep";
import { StepColumns, noSave } from "./StepColumns";
import type { PartnerHas } from "./photoExchange";
import { photoStatus, pickGeometry } from "./PickStep";
import { PhotoPair, type LocalPhoto } from "./ShootStep";

/**
 * Style and the Done screen (#19): the card you picked, in the frame you choose together; both press Done; then
 * each of you downloads your own copy, made in your browser. Laid out like Pick (the card on the right, the
 * cameras on the left), with the frames (Style) or Download (Done) where the shots were.
 */

export interface CardFileDeps {
  /** Draws the card as a JPEG (null if it couldn't). */
  makeCard: (card: CardRequest) => Promise<Blob | null>;
  /** Saves it to your downloads. */
  saveFile: (file: Blob, name: string) => void;
}
const browserFileDeps: CardFileDeps = { makeCard: makeCardInBrowser, saveFile: saveFileInBrowser };

/** CSS for a frame's fill: one colour, or top to bottom. */
function fillCss(frame: Frame, colours: BoothState["colours"]): string {
  // Gradient is your two colours, the host's at the top (#20 P15).
  const { fill } = frameLook(frame, colours);
  return fill.length > 1 ? `linear-gradient(to bottom, ${fill.join(", ")})` : fill[0]!;
}

export function StyleStep({
  booth,
  photos,
  you,
  partnerName,
  partnerHas,
  headingRef,
  onFrame,
  onReady,
  onLobby,
  changes,
  cameras,
  alone = false,
  fileDeps = browserFileDeps,
}: {
  booth: BoothState;
  photos: Map<number, LocalPhoto>;
  you: Role;
  partnerName: string;
  partnerHas: PartnerHas | null;
  headingRef: Ref<HTMLHeadingElement>;
  onFrame: (frame: Frame) => void;
  onReady: (ready: boolean) => void;
  /** On the Done screen: Back to lobby, or take it back (#25 P2). */
  onLobby: (ready: boolean) => void;
  changes: ReactNode;
  cameras: ReactNode;
  /** Your partner has left (the Done screen stays yours: #19 P11). */
  alone?: boolean;
  fileDeps?: Partial<CardFileDeps>;
}) {
  const done = booth.step === "done";
  const layout = LAYOUTS.find((l) => l.id === booth.layout)!;
  const look = CARD_FRAME[booth.layout];
  // On Style the card shows your own pick, even while you differ (#32 P14); on Done, the agreed one.
  const partnerRole: Role = you === "host" ? "guest" : "host";
  const shownFrame = done ? booth.frame : (booth.frames?.[you] ?? booth.frame);
  const theirFrame = booth.frames?.[partnerRole] ?? booth.frame;
  const frame = frameLook(shownFrame, booth.colours);
  const geo = pickGeometry(booth.layout);
  const cqw = (f: number) => `${(f * 100).toFixed(2)}cqw`;
  // The host's date (#19 P9); until the room has it, your own.
  const date = booth.date ?? localCardDate(new Date());
  const band = useRef<HTMLDivElement>(null);
  const [making, setMaking] = useState(false);
  const [failed, setFailed] = useState(false);
  // Go again appears once you've downloaded (#19 P10).
  const [downloaded, setDownloaded] = useState(false);
  const partner = you === "host" ? "guest" : "host";

  // Download needs every photo on the card here at full quality (#19 P8).
  const sideOf = (p: number) => booth.shoot.photos[p] ?? booth.left;
  const statuses = booth.pick.map((p) =>
    p === null ? null : photoStatus(photos.get(p), p, partnerHas),
  );
  const lost = statuses.some((s) => s?.lost);
  const halves = booth.pick.map((p) => {
    const photo = p === null ? undefined : photos.get(p);
    if (p === null || !photo?.you || !photo.partner || !photo.partnerFull) return null;
    return (sideOf(p) === you ? [photo.you, photo.partner] : [photo.partner, photo.you]) as [
      Blob,
      Blob,
    ];
  });
  // (A lost photo is never here at full quality, so this covers it too; `lost` only picks the message.)
  const ready = halves.every((h) => h !== null);
  // Go again: once you've downloaded, or straight away if the card can't be (you'd be stuck: #19 P10).
  const goAgainShown = downloaded || lost;

  const download = async () => {
    if (!ready || making) return;
    const makeCard = fileDeps.makeCard ?? browserFileDeps.makeCard;
    const saveFile = fileDeps.saveFile ?? browserFileDeps.saveFile;
    setMaking(true);
    setFailed(false);
    try {
      const font = (band.current && getComputedStyle(band.current).fontFamily) || "cursive";
      const dateEl = band.current?.querySelector<HTMLElement>("[data-card-date]");
      const dateFont = (dateEl && getComputedStyle(dateEl).fontFamily) || font;
      const file = await makeCard({
        layout: booth.layout,
        frame: booth.frame,
        date,
        photos: halves as Array<[Blob, Blob]>,
        font,
        dateFont,
        colours: booth.colours,
      });
      if (file) {
        try {
          saveFile(file, cardFileName(booth.layout, date));
        } catch {
          track("keepsake_failed", { activity: "photobooth", reason: "saving" });
          setFailed(true);
          return;
        }
        // #51 P4: kept (vs made): the "it worked" moment.
        track("keepsake_saved", { activity: "photobooth", format: madeOf(booth.layout) });
        setDownloaded(true);
      } else {
        track("keepsake_failed", { activity: "photobooth", reason: "drawing" });
        setFailed(true);
      }
    } catch {
      track("keepsake_failed", { activity: "photobooth", reason: "drawing" });
      setFailed(true);
    } finally {
      setMaking(false);
    }
  };

  // Under the cameras, filling the rest of the column: Download (Done), or the styles (Style).
  // Done (#32 P30): Download, then what's going on, then Lobby / Again and its line, then the reminder. Every
  // gap under a button is the same (12 px past its edge); lines of text sit close together.
  const downloadLines = done
    ? [
        lost
          ? "A photo was lost, so this card can't be downloaded"
          : !ready
            ? "Getting your photos…"
            : making
              ? "Making your card…"
              : failed
                ? "Couldn't make your card. Try again."
                : "",
        alone ? `${partnerName || "Your partner"} left. You can still download your card.` : "",
        !alone && !goAgainShown && booth.ready[partner]
          ? partnerLine(partnerName, booth.choice)
          : "",
      ].filter(Boolean)
    : [];
  // (A clash always shows, even before you download: it only arises once you both chose; #32 P42.)
  const choiceLine =
    done && (goAgainShown || booth.clash) ? doneChoiceLine(booth, you, partnerName, alone) : "";

  // Done (Style), or the Done screen's two choices once you've downloaded (#19 P10, #25 P1): Back to lobby and Go
  // again, both of you; below everything.
  const next = done ? null : (
    <div className="ready-box flex flex-col items-center gap-[11px]">
      {done ? (
        <DoneChoices booth={booth} you={you} alone={alone} onAgain={onReady} onLobby={onLobby} />
      ) : (
        <ReadyBox
          you={you}
          ready={booth.ready}
          partnerName={partnerName}
          onReady={onReady}
          label="Select"
          pressedLabel="Deselect"
          selected={FRAME_NAMES[theirFrame]}
          note={differNote({
            together: !alone,
            mine: shownFrame,
            theirs: theirFrame,
            theirName: FRAME_NAMES[theirFrame],
            partnerReady: booth.ready[partnerRole],
            clash: booth.clash,
            partnerName,
            onGo: () => onFrame(theirFrame),
          })}
        />
      )}
    </div>
  );

  // The card, exactly as it downloads (on a phone, first).
  const card = (
    <div className="[container-type:inline-size]">
      <div
        data-testid="style-card"
        {...noSave}
        className="shadow-[0_0_0_2px_var(--border),0_24px_40px_-24px_rgb(0_0_0/0.45)] select-none"
        style={{
          background: fillCss(shownFrame, booth.colours),
          color: frame.text,
          padding: `${cqw(look.border)} ${cqw(look.border)} 0`,
        }}
      >
        <ol
          aria-label="Your card"
          className={`grid ${layout.orientation === "sideways" ? "grid-cols-2" : "grid-cols-1"}`}
          style={{ gap: cqw(look.gap) }}
        >
          {booth.pick.map((p, slot) => (
            <li
              key={slot}
              className="relative overflow-hidden"
              style={{ aspectRatio: String(layout.photoAspect) }}
            >
              {p !== null && (
                <PhotoPair
                  photo={photos.get(p)}
                  left={sideOf(p)}
                  you={you}
                  index={p}
                  partnerName={partnerName}
                />
              )}
            </li>
          ))}
        </ol>
        <div
          ref={band}
          className="flex items-center justify-between font-hand"
          style={{ height: cqw(look.band), lineHeight: 1 }}
        >
          {/* (#36 P9: only on Done, so Done's preview is the finished card; the band stays there on Style, empty.) */}
          <span
            className={`font-bold ${done ? "" : "invisible"}`}
            aria-hidden={!done}
            style={{ fontSize: cqw(look.text) }}
          >
            {done ? "Magnolia" : ""}
          </span>
          <span
            data-card-date=""
            className="font-date"
            aria-hidden={!done}
            style={{ fontSize: cqw(look.text * 0.72) }}
          >
            {done ? formatCardDate(date) : ""}
          </span>
        </div>
      </div>
    </div>
  );

  // Pick, Style and Done keep the cameras in one place (#30 P39): stacked on the left, the card in the middle, the
  // heading and what to do on the right.
  const heading = (
    <h2
      ref={headingRef}
      tabIndex={-1}
      className="text-[28px] leading-tight font-black tracking-tight outline-none sm:text-[32px]"
    >
      {done ? doneHeading(booth.layout) : styleHeading(booth.layout)}
    </h2>
  );
  return (
    <div className="mt-2">
      {changes}
      <StepColumns
        cameras={cameras}
        card={card}
        ratio={geo.ratio}
        side={
          done ? (
            <div data-testid="done-actions" className="flex flex-col gap-4">
              {heading}
              <div className="flex flex-col text-sm text-ink-soft">
                <button
                  type="button"
                  className={`${button.primary} h-11 w-full justify-center`}
                  disabled={!ready || making}
                  onClick={download}
                >
                  Download
                </button>
                {downloadLines.map((line, n) => (
                  <p key={n} aria-hidden className={n === 0 ? "mt-[17px]" : "mt-1"}>
                    {line}
                  </p>
                ))}
                {goAgainShown && (
                  <div className="mt-[17px]">
                    <DoneChoices
                      booth={booth}
                      you={you}
                      alone={alone}
                      onAgain={onReady}
                      onLobby={onLobby}
                    />
                  </div>
                )}
                {choiceLine && (
                  <p
                    aria-hidden
                    className={`mt-[17px] ${booth.clash ? "font-semibold text-pink-ink" : ""}`}
                  >
                    {choiceLine}
                  </p>
                )}
                <p
                  className={`italic ${(goAgainShown ? choiceLine : downloadLines.length) ? "mt-1" : "mt-[17px]"}`}
                >
                  Don&apos;t forget to download your {madeOf(booth.layout)}
                </p>
                {/* (All read aloud: #19 review.) */}
                <p role="status" aria-label="Ready" className="sr-only">
                  {[...downloadLines, choiceLine].filter(Boolean).join(". ")}
                </p>
                {/* #51 P6: under everything in the column, once per date. */}
                <DateFeedback booth={getBooth()} />
              </div>
            </div>
          ) : (
            <>
              {heading}
              <StyleChooser
                booth={booth}
                you={you}
                partnerName={partnerName}
                together={!alone}
                myColour={colourOf(booth.colours[you], you).colour}
                partnerColour={colourOf(booth.colours[partner], partner).colour}
                onFrame={onFrame}
                ready={next}
              />
            </>
          )
        }
      />
    </div>
  );
}

/** What your partner chose on the Done screen (a Ready from before #25 said nothing: a Go again). */
function partnerLine(partnerName: string, choice: BoothState["choice"]): string {
  const who = partnerName || "Your partner";
  return choice === "lobby"
    ? `${who} wants to go back to the lobby`
    : `${who} is ready to go again`;
}

/**
 * The Done screen's two choices (#25 P1-P3): Back to lobby on the left, Go again on the right. Each needs both of
 * you; pressing one takes back the other (the room keeps it straight). Alone, Back to lobby works on your own; Go
 * again waits for your partner.
 */
/** Done's line under Lobby / Again: "Waiting for Sienna", or what your partner chose. */
function doneChoiceLine(booth: BoothState, you: Role, partnerName: string, alone: boolean): string {
  const partner: Role = you === "host" ? "guest" : "host";
  const choice = booth.choice ?? "again";
  const mine = booth.ready[you];
  const theirs = !alone && booth.ready[partner];
  if (booth.clash) return "You both need to pick the same one";
  if (mine && !theirs && !alone) return `Waiting for ${partnerName || "your partner"}`;
  if (!mine && theirs) return partnerLine(partnerName, choice);
  return "";
}

function DoneChoices({
  booth,
  you,
  alone,
  onAgain,
  onLobby,
}: {
  booth: BoothState;
  you: Role;
  alone: boolean;
  onAgain: (ready: boolean) => void;
  onLobby: (ready: boolean) => void;
}) {
  const choice = booth.choice ?? "again";
  const mine = booth.ready[you] ? choice : null;
  const choiceButton = (
    which: "lobby" | "again",
    label: string,
    onPress: (ready: boolean) => void,
    disabled: boolean,
  ) => {
    const pressed = mine === which;
    return (
      // The same size either way ("Go again" / "Not yet"), so nothing moves when pressed.
      <button
        type="button"
        className={`${pressed ? button.secondary : button.primary} h-11 w-full min-w-0 justify-center px-3`}
        disabled={disabled && !pressed}
        onClick={() => onPress(!pressed)}
      >
        {pressed ? "Not yet" : label}
      </button>
    );
  };
  return (
    <div className="grid w-full grid-cols-2 gap-2">
      {choiceButton("lobby", "Lobby", onLobby, false)}
      {choiceButton("again", "Again", onAgain, alone)}
    </div>
  );
}

/** A strip or a card, from the layout (#30 P18): 4-cut is a strip, the rest are cards. */
function madeOf(layout: LayoutId): "strip" | "card" {
  return LAYOUTS.find((l) => l.id === layout)?.format === "strip" ? "strip" : "card";
}
export function doneHeading(layout: LayoutId): string {
  return `Your ${madeOf(layout)} is ready`;
}
export function styleHeading(layout: LayoutId): string {
  return `Style your ${madeOf(layout)}`;
}

/** Style's groups (#30 P38): the plain colours, and the gradient made from your two colours. */
const STYLE_GROUPS: Array<{ id: string; name: string; frames: Frame[] }> = [
  { id: "classic", name: "Classic", frames: FRAMES.filter((f) => f !== "gradient") },
  { id: "yours", name: "Special", frames: ["gradient"] },
];

function Dots({
  mine,
  theirs,
  me,
  them,
  size = "size-4",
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
        <span className={`${size} rounded-full ring-2 ring-card`} style={{ background: me }} />
      )}
      {theirs && (
        <span className={`${size} rounded-full ring-2 ring-card`} style={{ background: them }} />
      )}
    </span>
  );
}

/**
 * Style (#30 P38), like the lobby: each of you picks a style (your dot and your partner's), in tabs (Classic, Your
 * colours); Done when you both picked the same, else "Go to Sam's choice".
 */
export function StyleChooser({
  booth,
  you,
  partnerName,
  together,
  myColour,
  partnerColour,
  onFrame,
  ready,
}: {
  booth: BoothState;
  you: Role;
  partnerName: string;
  together: boolean;
  myColour: string;
  partnerColour: string;
  onFrame: (frame: Frame) => void;
  /** Done / Not done and its status (shown when you agree). */
  ready: ReactNode;
}) {
  const partner: Role = you === "host" ? "guest" : "host";
  const mine = booth.frames?.[you] ?? booth.frame;
  const theirs = together ? (booth.frames?.[partner] ?? booth.frame) : null;
  const groupOf = (f: Frame) => STYLE_GROUPS.find((g) => g.frames.includes(f))!.id;
  const [tab, setTab] = useState(() => groupOf(mine));
  const Who = partnerName || "Your partner";
  const list = STYLE_GROUPS.find((g) => g.id === tab)!.frames;
  return (
    <div className="flex flex-col gap-3">
      <div role="tablist" aria-label="Kinds of style" className="flex gap-2">
        {STYLE_GROUPS.map((g) => {
          const on = tab === g.id;
          return (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setTab(g.id)}
              className={`press shrink inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring ${on ? "bg-foreground text-background shadow-none" : "bg-secondary text-secondary-foreground"}`}
            >
              {g.name}
              <Dots
                mine={groupOf(mine) === g.id}
                theirs={theirs !== null && groupOf(theirs) === g.id}
                me={myColour}
                them={partnerColour}
                size="size-3"
              />
            </button>
          );
        })}
      </div>
      <div
        role="radiogroup"
        aria-label="Styles"
        className="grid grid-cols-2 gap-2 rounded-[22px] bg-muted p-2.5"
      >
        {list.map((f) => {
          const isMine = mine === f;
          const isTheirs = theirs === f;
          return (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={isMine}
              aria-label={`${FRAME_NAMES[f]}${isTheirs && !isMine ? `, ${Who}'s pick` : ""}`}
              onClick={() => !isMine && onFrame(f)}
              data-mine={isMine || undefined}
              data-theirs={isTheirs || undefined}
              className="press shrink pick-pill flex h-11 items-center gap-2 rounded-full bg-card px-2.5 text-left text-sm font-extrabold outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {/* The style's colour, as a rounded square (the round dots are people, #32 P28). */}
              <span
                aria-hidden
                data-swatch=""
                className="size-6 shrink-0 rounded-[7px] shadow-[inset_0_0_0_1.5px_rgb(0_0_0/0.15)]"
                style={{ background: fillCss(f, booth.colours) }}
              />
              <span className="min-w-0 flex-1 truncate">{FRAME_NAMES[f]}</span>
              <Dots mine={isMine} theirs={isTheirs} me={myColour} them={partnerColour} />
            </button>
          );
        })}
      </div>
      {ready}
    </div>
  );
}
