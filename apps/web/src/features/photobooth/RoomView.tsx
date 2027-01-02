"use client";

import {
  arrivalColour,
  canSwap,
  colourOf,
  formatRoomCode,
  photoCount,
  type ActivityId,
  type ColourId,
  type Frame,
  type LayoutId,
  type Peer,
  type Role,
  type ShootSettings,
  secondsPerPhoto,
  type RollTab,
} from "@magnolia/shared";
import { ArrowLeft, LogOut } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { Dialog } from "@/components/ui/Dialog";
import { button } from "@/components/ui/styles";
import { problemMessage } from "@/features/rooms/api";
import type { ConnectionDeps, RoomConnection, RoomState } from "@/features/rooms/connection";
import type { CreateDoodle } from "@/features/doodle/DoodleStep";
import { Turnstile } from "@/features/rooms/Turnstile";
import { LOBBY_ACTIVITIES } from "@/features/activities/activities";
import { ActivityPicker } from "@/features/lobby/ActivityPicker";
import { RoomChip } from "@/features/rooms/RoomChip";
import { deviceOffset, rememberShowTime, showTimeRemembered } from "@/features/rooms/timeMemory";
import { ThemeToggle } from "@/features/theme/theme";
import { useRoomConnection } from "@/features/rooms/useRoomConnection";
import type { CallController, CallDeps, CallState } from "@/features/call/call";
import { PartnerTile, SelfTile, type Palette, type TileShape } from "@/features/call/CallTiles";
import { useCall } from "@/features/call/useCall";
import { useConnectionBars } from "@/features/call/useConnectionBars";
import { useSpeaking } from "@/features/call/speaking";
import {
  ColourMatch,
  ColourMatchBar,
  type ColourMatchProps,
} from "@/features/colour-match/ColourMatch";
import {
  SuitYourself,
  SuitYourselfBar,
  type SuitYourselfProps,
  type Table as SuitTable,
} from "@/features/suit-yourself/SuitYourself";
import {
  DialedIn,
  DialedInBar,
  callQuiet,
  type DialedInProps,
} from "@/features/dialed-in/DialedIn";
import { Stacked, StackedBar, type StackedProps } from "@/features/stacked/Stacked";
// MOCKUP ONLY (exp/room-time-warning-mockups): the room-time warning's options.
import {
  Note,
  Pill,
  PillPhone,
  TimeUp,
  useMorph,
  useRoomTimeMock,
} from "@/features/mockup-room-time/RoomTime";
import { RoomTimePanel } from "@/features/mockup-room-time/Panel";
import { saveDisplayName, useDisplayName } from "./displayName";
import { PickStep } from "./PickStep";
import { StyleStep } from "./StyleStep";
import type { PhotoChannelLike } from "./photoExchange";
import {
  LayoutChooser,
  ReadyBox,
  differNote,
  layoutCopy,
  STEP_LABEL,
  StepsBar,
  SwapSidesButton,
  boothChangeText,
} from "./LayoutStep";
import {
  CountdownOverlay,
  ShootSettingsBar,
  PhotoFrame,
  PhotoSlots,
  BigPhoto,
  frameWidth,
  stoppedText,
  useShoot,
  type ShootDeps,
} from "./ShootStep";
import { roomPath } from "@/features/rooms/roomLinks";

const noop = () => () => {};
/** #80: Doodle's screen, loaded only on its step. */
const DoodleStep = lazy(() => import("@/features/doodle/DoodleStep"));

/** True only in the browser (false during server rendering), without a hydration mismatch. */
function useIsBrowser() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

interface Props {
  code: string;
  /** For tests: replace how the connection checks the code / opens sockets. */
  connectionDeps?: Partial<ConnectionDeps>;
  /** For tests: replace the camera / video link. */
  callDeps?: Partial<CallDeps>;
  /** For tests: replace how photos are taken. */
  shootDeps?: ShootDeps;
  /** #80: makes Doodle's sync and page engine (the default is DoodleStep's `createDoodle`); for tests. */
  createDoodle?: CreateDoodle;
}

/**
 * The booth room: connects to the realtime server, shows the code to share, who's here, the live video call,
 * and the photobooth steps. You change your name from your own name tag.
 */
export function RoomView({ code, connectionDeps, callDeps, shootDeps, createDoodle }: Props) {
  const router = useRouter();
  const name = useDisplayName();
  const { state, connection } = useRoomConnection(code, {
    ...connectionDeps,
    getName: () => name,
  });
  const { call, controller } = useCall(connection, callDeps);

  const leave = () => {
    connection.leave();
    router.push("/");
  };

  return (
    <div
      className={
        // Doodle (#80 P2): its mockup's, the whole window and no scrolling (the page as big as it fits).
        state.phase === "in-room" && state.booth.step === "draw"
          ? "relative mx-auto flex h-dvh max-w-[90rem] flex-col overflow-hidden px-4 pt-3 pb-5 sm:px-8"
          : // Suit Yourself, Dialed In and Stacked: their mockups' own width and padding (#61, #65, #71; written down
            // in their specs). The lobby too: its mockup's (#67, written down in its spec's Changes).
            state.phase === "in-room" &&
              (state.booth.step === "suit-yourself" ||
                state.booth.step === "dialed-in" ||
                state.booth.step === "stacked" ||
                state.booth.step === "lobby")
            ? "relative mx-auto flex min-h-dvh max-w-[90rem] flex-1 flex-col px-4 pt-3 pb-5 sm:px-8"
            : "mx-auto flex min-h-dvh max-w-6xl flex-col min-[1440px]:max-w-[1360px] px-5 py-4 sm:py-5"
      }
    >
      {state.phase === "in-room" || roomHasEnded(state) ? null : (
        <Link href="/" className={`${button.ghost} -ml-2 self-start`}>
          <ArrowLeft className="size-4" /> All activities
        </Link>
      )}

      {state.phase === "in-room" ? (
        <InRoom
          code={code}
          state={state}
          onRename={(next) => connection.setName(saveDisplayName(next))}
          onColour={(colour) => connection.setColour(colour)}
          onActivity={(activity) => connection.setActivity(activity)}
          onRandom={(tab) => connection.roll(tab)}
          onShowTime={(on) => {
            rememberShowTime(on);
            connection.setTime(on ? deviceOffset() : null);
          }}
          onChooseLayout={(layout) => connection.setLayout(layout)}
          onSwapSides={() => connection.swapSides()}
          onReady={(ready, card) => connection.setReady(ready, card)}
          onLobby={(ready) => connection.backToLobby(ready)}
          colourMatch={{
            onSettings: (settings) => connection.setColourSettings(settings),
            onReady: (ready) => connection.colourReady(ready),
            onLock: (round, guess) => connection.colourLock(round, guess),
            onEnd: (choice, ready) => connection.colourEnd(choice, ready),
          }}
          dialedIn={{
            onSettings: (settings) => connection.setDialedSettings(settings),
            onReady: (ready) => connection.dialedReady(ready),
            onLock: (round, guess) => connection.dialedLock(round, guess),
            onEnd: (choice, ready) => connection.dialedEnd(choice, ready),
          }}
          stacked={{
            onSettings: (level) => connection.setStackedSettings(level),
            onReady: (ready) => connection.stackedReady(ready),
            onLock: (round, count, ms) => connection.stackedLock(round, count, ms),
            onEnd: (choice, ready) => connection.stackedEnd(choice, ready),
          }}
          suitYourself={{
            onPick: (seq, guess) => connection.suitPick(seq, guess),
            onContinue: () => connection.suitContinue(),
            onEnd: (choice, ready) => connection.suitEnd(choice, ready),
          }}
          onMovePhoto={(slot, photo, was) => connection.setPick(slot, photo, was)}
          onFrame={(frame) => connection.setFrame(frame)}
          onSetShoot={(s) => connection.setShoot(s)}
          onStopShoot={(why) => connection.stopShoot(why)}
          onLeave={leave}
          call={call}
          callController={controller}
          shootDeps={shootDeps}
          doodle={{ connection, create: createDoodle }}
        />
      ) : (
        <RoomStatus
          state={state}
          onRetry={() => connection.start()}
          onSolve={(t) => connection.solveChallenge(t)}
        />
      )}
      {/* MOCKUP ONLY (exp/room-time-warning-mockups): the room-time warning's controls. */}
      <RoomTimePanel />
    </div>
  );
}

// --- Before / after being in the room ---

function RoomStatus({
  state,
  onRetry,
  onSolve,
}: {
  state: Exclude<RoomState, { phase: "in-room" }>;
  onRetry: () => void;
  onSolve: (token: string) => void;
}) {
  if (state.phase === "checking" || state.phase === "connecting") {
    return (
      <Centered>
        <p role="status" className="text-2xl font-black">
          Opening the room…
        </p>
      </Centered>
    );
  }
  if (state.phase === "challenge") {
    return (
      <Centered>
        <h1 className="text-4xl font-black tracking-tight">One quick check</h1>
        <p className="text-ink-soft">
          Lots of people on your network are using Magnolia. Please confirm you&apos;re a person.
        </p>
        <div className="w-full max-w-xs">
          <Turnstile action="join" onToken={(t) => t && onSolve(t)} />
        </div>
      </Centered>
    );
  }
  return <Ended state={state} onRetry={onRetry} />;
}

/** "This room has ended" (#32 round 4): just the title and Back, to the home page; no arrow, no other buttons. */
function roomHasEnded(state: RoomState): boolean {
  return (
    state.phase === "ended" &&
    (state.reason === "session-ended" ||
      (state.reason === "failed" && state.failure?.problem === "room-ended"))
  );
}

const FAILED_TITLES: Partial<Record<string, string>> = {
  "room-not-found": "No room here",
  "room-ended": "This room has ended",
};

function Ended({
  state,
  onRetry,
}: {
  state: Extract<RoomState, { phase: "ended" }>;
  onRetry: () => void;
}) {
  const joinAnother = (
    <Link href="/photobooth?action=join" className={button.secondary}>
      Enter a code
    </Link>
  );
  const createNew = (
    <Link href="/photobooth?action=create" className={button.primary}>
      Create a new room
    </Link>
  );
  const tryAgain = (
    <button type="button" onClick={onRetry} className={button.primary}>
      Try again
    </button>
  );

  const content: Record<typeof state.reason, { title: string; text: string; actions: ReactNode }> =
    {
      failed: {
        title: FAILED_TITLES[state.failure?.problem ?? ""] ?? "Can't join this room",
        text: !state.failure
          ? ""
          : state.failure.problem === "room-full"
            ? // A new device is told "full" for up to a minute while the old one's connection times out.
              `${problemMessage(state.failure)} Just switched devices? Wait a minute, then try again.`
            : problemMessage(state.failure),
        actions:
          state.failure?.problem === "unreachable" || state.failure?.problem === "room-full" ? (
            <>
              {tryAgain}
              {joinAnother}
            </>
          ) : state.failure?.problem === "busy-today" ? (
            // (#42 P14: no new rooms until 00:00 UTC; joining a partner who's waiting still works.)
            joinAnother
          ) : (
            <>
              {createNew}
              {joinAnother}
            </>
          ),
      },
      "seat-taken": {
        title: "Your seat was taken",
        text: "Someone joined this room from another device while you were away.",
        actions: (
          <>
            {createNew}
            {joinAnother}
          </>
        ),
      },
      "session-ended": {
        title: "This room has ended",
        text: "Start a new one to keep going.",
        actions: createNew,
      },
      replaced: {
        title: "Open somewhere else",
        text: "You opened this room in another tab or on another device.",
        actions: (
          <button type="button" onClick={onRetry} className={button.primary}>
            Use it here instead
          </button>
        ),
      },
      left: { title: "You left the room", text: "", actions: createNew },
      "room-busy": {
        title: "This room has been very busy",
        text: problemMessage({
          problem: "room-busy",
          retryAfterSeconds: state.failure?.retryAfterSeconds,
        }).replace(/^This room has been very busy\. /, ""),
        actions: tryAgain,
      },
      "too-busy": {
        title: "Too much activity",
        text: "This room received more messages than it allows. Wait a little, then try again.",
        actions: tryAgain,
      },
      unreachable: {
        title: "Lost connection",
        text: "We couldn't reconnect to the room. Check your internet and try again.",
        actions: tryAgain,
      },
    };
  const c = roomHasEnded(state)
    ? {
        title: "This room has ended",
        text: "",
        actions: (
          <Link href="/" className={button.primary}>
            Back
          </Link>
        ),
      }
    : content[state.reason];
  return (
    <Centered>
      <h1 className="text-4xl font-black tracking-tight sm:text-5xl">{c.title}</h1>
      {c.text && (
        <p role="alert" className="text-ink-soft">
          {c.text}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-3">{c.actions}</div>
    </Centered>
  );
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex flex-1 flex-col items-center justify-center gap-4 text-center">
      {children}
    </main>
  );
}

// --- In the room ---

const ACCENT: Record<Role, "pink" | "blue"> = { host: "pink", guest: "blue" };
/** How tall the cameras may be on Get ready and during the shoot: the photos under them show without scrolling. */
const GET_READY_CAMERAS_HEIGHT = "52vh";
// (#30 P41: the same as Get ready, so nothing jumps when you both press Ready.)
const SHOOT_CAMERAS_HEIGHT = GET_READY_CAMERAS_HEIGHT;
/**
 * The lobby's cameras (#20 P4): as big as fits under the top bar with the tabs' row, the cards and Ready under them
 * (4:3 each), and no wider than the page. The same alone and together. #67 P2: the tabs' row's height shorter than
 * before, so the lobby still fits 1280 × 800 with no scrolling. #73: 0.75 rem shorter again for Stacked's sixth pill (six
 * fill the list's 19 rem cap, 20 px taller than five), as #67's Changes said; about 389 × 292 each at 1280 × 800.
 */
const LOBBY_CAMERAS_HEIGHT = "calc(100dvh - 31.75rem)";
/** The lobby's cameras' width (#20 P4): never smaller than today's on a short screen (review). */
const LOBBY_CAMERAS_WIDTH = `max(calc(${LOBBY_CAMERAS_HEIGHT} * 8 / 3 + 1rem), 47rem)`;
/** Layout's cameras (#30 P24): as the lobby's were before #67 (Layout has no tabs' row). */
const LAYOUT_CAMERAS_HEIGHT = "calc(100dvh - 27.5rem)";

function InRoom({
  code,
  state,
  onRename,
  onColour,
  onActivity,
  onRandom,
  onShowTime,
  onChooseLayout,
  onSwapSides,
  onReady,
  onLobby,
  onMovePhoto,
  onFrame,
  onSetShoot,
  onStopShoot,
  onLeave,
  call,
  callController,
  shootDeps,
  colourMatch,
  suitYourself,
  dialedIn,
  stacked,
  doodle,
}: {
  code: string;
  state: Extract<RoomState, { phase: "in-room" }>;
  onRename: (name: string) => void;
  onColour: (colour: ColourId) => void;
  onActivity: (activity: ActivityId) => void;
  /** Random (#30 P17). */
  onRandom: (tab: RollTab) => void;
  /** "Show my local time" (#30 P11). */
  onShowTime: (on: boolean) => void;
  onChooseLayout: (layout: LayoutId) => void;
  onSwapSides: () => void;
  /** On Pick, with the card you saw (#18 P8). */
  onReady: (ready: boolean, card?: Array<number | null>) => void;
  /** The Done screen's Back to lobby (#25 P2). */
  onLobby: (ready: boolean) => void;
  onMovePhoto: (slot: number, photo: number | null, was: number | null) => void;
  onFrame: (frame: Frame) => void;
  onSetShoot: (settings: ShootSettings) => void;
  onStopShoot: (why: "stop" | "camera-off" | "connection") => void;
  onLeave: () => void;
  /** Colour Match (#57). */
  colourMatch: Pick<ColourMatchProps, "onSettings" | "onReady" | "onLock" | "onEnd">;
  /** Suit Yourself (#61). */
  suitYourself: Pick<SuitYourselfProps, "onPick" | "onContinue" | "onEnd">;
  /** Dialed In (#65). */
  dialedIn: Pick<DialedInProps, "onSettings" | "onReady" | "onLock" | "onEnd">;
  /** Stacked (#71). */
  stacked: Pick<StackedProps, "onSettings" | "onReady" | "onLock" | "onEnd">;
  /** Doodle (#80): the room's connection for its sync, and (for tests) what makes it. */
  doodle?: { connection: RoomConnection | null; create?: CreateDoodle };
  call: CallState;
  callController: CallController | null;
  shootDeps?: ShootDeps;
}) {
  const isBrowser = useIsBrowser();
  const mock = useRoomTimeMock();
  const mockNote = useRef<HTMLSpanElement>(null);
  const mockPill = useRef<HTMLSpanElement>(null);
  const mockPhonePill = useRef<HTMLSpanElement>(null);
  useMorph(mock, mockNote, [mockPill, mockPhonePill]);
  const shareUrl = isBrowser ? `${window.location.origin}${roomPath(code)}` : roomPath(code);
  const partner: Peer | undefined = state.peers[0];
  // Their name stays known after they leave ("Sam left, so the shoot stopped", not "Your partner left").
  const [lastPartnerName, setLastPartnerName] = useState(partner?.name ?? "");
  if (partner && partner.name !== lastPartnerName) setLastPartnerName(partner.name);
  const partnerName = partner?.name ?? lastPartnerName;
  const partnerRole: Role = state.you.role === "host" ? "guest" : "host";
  const youSpeaking = useSpeaking(call.local, call.audio);
  // A new step: keyboard focus goes to its heading (the button you pressed is gone).
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const partnerSpeaking = useSpeaking(call.remote, call.audio);
  const [askLeave, setAskLeave] = useState(false);
  const shoot = useShoot({
    code,
    booth: state.booth,
    you: state.you.role,
    clockOffset: state.clockOffset,
    // (Not paused while reconnecting: the room decides which photos count, for both of you; #17 P23.)
    canTake: call.camera,
    // (The browser's data channel: the parts the exchange uses.)
    channel: call.photoChannel as unknown as PhotoChannelLike | null,
    ...(shootDeps ? { deps: shootDeps } : {}),
  });
  const shown = shoot.shown;
  // 1080p only on the Shoot step (#27 P1): sharper photos, the camera working harder only for the shoot.
  // (The step on your screen: after the last photo it shows Pick before the room's next message says so.)
  const onShootStep = shown.step === "shoot";
  useEffect(() => {
    callController?.setCameraSize(onShootStep ? "photo" : "call");
  }, [callController, onShootStep]);
  const screenKey = `${shown.step}:${shown.step === "shoot" ? shown.shoot.screen : ""}`;
  const shownScreen = useRef(screenKey);
  useEffect(() => {
    if (shownScreen.current === screenKey) return;
    shownScreen.current = screenKey;
    stepHeading.current?.focus();
  }, [screenKey]);

  // Mid-shoot, your camera going off (it died: #42 P4), or the video connection to your partner failing, stops it
  // (#17 P20). The run as on your screen (over after its last photo, before the room says so), and one Stop per run
  // (#42 P6: it used to be sent again on every screen update while the connection was down).
  const runKey = shown.shoot.run ? shown.shoot.run.startedAt : null;
  const running = runKey !== null;
  const stopRef = useRef(onStopShoot);
  useEffect(() => {
    stopRef.current = onStopShoot;
  });
  const stoppedRun = useRef<number | null>(null);
  const stopOnce = useCallback(
    (why: "camera-off" | "connection") => {
      if (runKey === null || stoppedRun.current === runKey) return;
      stoppedRun.current = runKey;
      stopRef.current(why);
    },
    [runKey],
  );
  // (Also a shoot that starts with your camera already off: your partner's Ready landed just before yours was taken
  // back; review.)
  // (A camera that's there but off: not before it's been turned on, e.g. a page loading mid-shoot.)
  const cameraOff = !!call.local && !call.camera;
  useEffect(() => {
    if (running && cameraOff) stopOnce("camera-off");
  }, [running, cameraOff, stopOnce]);
  useEffect(() => {
    if (running && call.link === "failed") stopOnce("connection");
  }, [running, call.link, stopOnce]);
  // Your camera off with your Ready in (Get ready, or between photos in 1 by 1): taken back, so a shoot never runs
  // without you (#42 P1).
  const myReady = shown.step === "shoot" && !running && shown.ready[state.you.role];
  const readyCameraWasOn = useRef(call.camera);
  useEffect(() => {
    if (readyCameraWasOn.current && !call.camera && myReady) onReady(false);
    readyCameraWasOn.current = call.camera;
  }, [call.camera, myReady, onReady]);

  // The lobby (#20): where you meet, set your name and colour, and choose what to do.
  const inLobby = shown.step === "lobby";
  const inColourMatch = shown.step === "colour-match";
  const inSuit = shown.step === "suit-yourself";
  const inDialed = shown.step === "dialed-in";
  const inStacked = shown.step === "stacked";
  const inDraw = shown.step === "draw";
  // Suit Yourself's table as shown (it plays each change out), for the bar's whose turn (#61 P13).
  const [suitTable, setSuitTable] = useState<SuitTable | null>(null);
  // Each person's colour (#20 P15): yours as you just clicked it (until the room answers), else the room's.
  const myColour: ColourId =
    state.colourWish ?? colourOf(state.booth.colours[state.you.role], state.you.role).id;
  const partnerColour = state.booth.colours[partnerRole];
  const myPalette: Palette = colourOf(myColour);
  // (Before they've arrived: never shown in your colour, review.)
  const partnerPalette: Palette = colourOf(
    partnerColour ?? arrivalColour(partnerRole, undefined, myColour),
  );
  // "Show my local time" (#30 P11): on unless you switched it off on this browser.
  const [showTime, setShowTime] = useState(showTimeRemembered);
  const ready = (r: boolean, card?: Array<number | null>) => onReady(r, card);
  // #48 P7: a shoot only starts with the video (and its photo channel) up, so the photos can reach each other.
  const videoUp = call.link === "connected" && call.photoChannel !== null;
  // …and on Pick, once it has dropped (or failed), what hasn't arrived shows as lost instead of waiting forever.
  const linkDown = call.link === "failed" || (call.linkedOnce && call.link !== "connected");
  const who = (partner?.name ?? lastPartnerName) || "Your partner";

  const selfTile = (shape?: TileShape) => (
    <SelfTile
      {...shape}
      call={call}
      controller={callController}
      accent={ACCENT[state.you.role]}
      palette={myPalette}
      label={state.you.name || "You"}
      speaking={youSpeaking}
      role={state.you.role}
      // Your name, colour and local time are set from your tag, in the lobby only (#20 P10, #30 P9).
      menu={
        inLobby
          ? {
              name: state.you.name,
              onRename,
              colour: myColour,
              partnerColour,
              partnerName: partner?.name ?? lastPartnerName,
              onColour,
              showTime,
              onShowTime: (on: boolean) => {
                setShowTime(on);
                onShowTime(on);
              },
            }
          : undefined
      }
      // Your local time only in the lobby (#30 P30: it distracts while you pose).
      offset={inLobby ? state.booth.times[state.you.role] : null}
      step={state.booth.step}
      signal={signal.you}
      // (#42 P2: your camera stays on until the shoot stops.)
      shooting={running}
    />
  );
  // Signal bars (#36 P10): on whoever's tile it is.
  const signal = useConnectionBars(callController, {
    // (Only while connected: nothing goes out otherwise; #36 review.)
    mine: !!call.local && call.camera && call.link === "connected",
    theirs:
      !!partner && !!call.remote && (call.partnerMedia?.camera ?? false) && call.link !== "failed",
  });
  const partnerTile = (shape?: TileShape) => (
    <PartnerTile
      {...shape}
      call={call}
      controller={callController}
      accent={ACCENT[partnerRole]}
      palette={partnerPalette}
      partnerName={partner ? partner.name : null}
      present={!!partner}
      // Gone mid-activity (#20 P9): you stay where you are; they can come back with the code.
      leftMessage={!inLobby ? `${who} left. They can rejoin with the code.` : undefined}
      speaking={!!partner && partnerSpeaking}
      role={partnerRole}
      offset={inLobby ? state.booth.times[partnerRole] : null}
      // (#36 P11: the signal note's wording, and whether it opens by itself.)
      step={state.booth.step}
      signal={signal.partner}
      sizeLabel={signal.partnerSize}
      // Dialed In (#65 P11): their voice paused from the 3-2-1 until the reveal.
      silenced={callQuiet(shown)}
    />
  );

  // Like a real photobooth: the same order on both screens (the room's), host on the left to start.
  const tiles = (shape?: TileShape) =>
    state.booth.left === state.you.role ? (
      <>
        {selfTile(shape)}
        {partnerTile(shape)}
      </>
    ) : (
      <>
        {partnerTile(shape)}
        {selfTile(shape)}
      </>
    );
  const changes = partner ? (
    // Who changed what: obvious on screen, so only read aloud (screen readers).
    <p role="status" aria-label="Booth changes" className="sr-only">
      {boothChangeText(
        state.booth,
        state.boothChangedBy,
        state.boothChange,
        state.you.role,
        partner.name,
      )}
    </p>
  ) : null;
  const stopped = stoppedText(
    shown.shoot.stopped,
    state.you.role,
    partner?.name ?? lastPartnerName,
  );
  const stoppedLine =
    shown.step === "shoot" && stopped ? (
      <p role="alert" className="mt-3 text-center text-sm font-medium text-pink-ink">
        {stopped}
      </p>
    ) : null;

  const booth = (
    <section aria-label="Booth">
      <div className="grid grid-cols-2 gap-4">
        {/* Like a real photobooth: the same order on both screens (the room's), host on the left to start. */}
        {tiles()}
      </div>
    </section>
  );

  // Leave room asks first, so a stray click can't take you out (#17 P25, #20 P8).
  const leaveButton = (
    <>
      {/* (A quiet link, like All activities: darker words on hover, nothing else; #32 round 4.) */}
      <button
        type="button"
        onClick={() => setAskLeave(true)}
        aria-label="Leave room"
        className="inline-flex h-10 items-center gap-1.5 rounded-full px-2 text-sm font-bold text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <LogOut aria-hidden className="size-4" />{" "}
        <span className="sr-only sm:not-sr-only">Leave</span>
      </button>
      <Dialog open={askLeave} onClose={() => setAskLeave(false)} title="Leave room">
        <p className="text-sm text-ink-soft">
          Are you sure you want to leave this room? You can come back with the code while the room
          is open.
        </p>
        <div className="mt-5 flex justify-end gap-3">
          <button
            type="button"
            data-autofocus=""
            className={button.secondary}
            onClick={() => setAskLeave(false)}
          >
            Stay
          </button>
          <button type="button" className={button.primary} onClick={onLeave}>
            Leave
          </button>
        </div>
      </Dialog>
    </>
  );

  if (mock.end) return <TimeUp />;
  return (
    <div
      data-testid="room-page"
      className={`relative flex flex-1 flex-col ${inDraw ? "min-h-0" : ""} ${inLobby || shown.step === "layout" ? "" : "compact-tiles"}`}
    >
      {/* The top bar on every room screen (#20 P5): Leave room; the steps (in an activity); Room and the code. */}
      {/* (#80 fidelity: Doodle's window never scrolls, so its bar isn't sticky: sticky inside its padded wrapper sat it
          12 px low.) */}
      <header
        className={`glass-bar ${inDraw ? "relative" : "sticky top-3"} z-40 -mx-2 flex flex-wrap items-center justify-between gap-2 rounded-[28px] px-3 py-3 sm:-mx-5 sm:px-6 sm:py-3.5 lg:grid lg:grid-cols-[auto_1fr_auto]`}
      >
        <span className="pt-0.5 pb-1 font-hand text-[28px] leading-none font-bold sm:text-[34px]">
          Magnolia
        </span>
        {inColourMatch && shown.colourMatch ? (
          // Colour Match's own bar (#57 P8): a pill per round and the score.
          <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
            <ColourMatchBar
              m={shown.colourMatch}
              you={state.you.role}
              myName={state.you.name}
              partnerName={partnerName}
              colours={{ mine: myPalette, theirs: partnerPalette }}
            />
          </div>
        ) : inDialed && shown.dialedIn ? (
          // Dialed In's own bar (#65 P12): a pill per round and the score.
          <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
            <DialedInBar
              m={shown.dialedIn}
              you={state.you.role}
              partnerName={partnerName || state.booth.names[partnerRole] || ""}
              colours={{ mine: myPalette, theirs: partnerPalette }}
            />
          </div>
        ) : inStacked && shown.stacked ? (
          // Stacked's own bar (#71 P10): a pill per round, a dot for whoever was quicker.
          <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
            <StackedBar
              m={shown.stacked}
              you={state.you.role}
              partnerName={partnerName || state.booth.names[partnerRole] || ""}
              colours={{ mine: myPalette, theirs: partnerPalette }}
              clockOffset={state.clockOffset}
              present={!!partner}
            />
          </div>
        ) : inSuit ? (
          // Suit Yourself's own bar (#61 P13): whose turn, and their four dots.
          <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
            <SuitYourselfBar
              t={suitTable}
              you={state.you.role}
              partnerName={partnerName || state.booth.names[partnerRole] || "Your partner"}
              colours={{ mine: myPalette, theirs: partnerPalette }}
            />
          </div>
        ) : inDraw ? (
          // Doodle's own bar (#80): its pill (on a computer; the mockup's).
          <div className="order-last hidden w-full justify-center lg:order-none lg:flex lg:w-auto">
            <span className="rounded-full bg-foreground px-3 py-1 text-sm font-extrabold text-background">
              Doodle
            </span>
          </div>
        ) : !inLobby ? (
          <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
            <StepsBar
              current={
                STEP_LABEL[
                  shown.step as Exclude<
                    typeof shown.step,
                    "lobby" | "colour-match" | "suit-yourself" | "dialed-in" | "stacked" | "draw"
                  >
                ]
              }
              // No going back from the shoot (#32 P18), nor from Pick or later (#18 P9).
              onBack={undefined}
            />
          </div>
        ) : (
          <span className="hidden lg:block" />
        )}
        <div
          data-testid="booth-chip"
          className="flex items-center gap-1.5 sm:gap-2.5 lg:justify-self-end"
        >
          {mock.phase && mock.pillLeft !== null && (
            <span
              ref={mockPill}
              className={`hidden sm:inline-flex ${mock.phase === "note" ? "invisible" : ""}`}
            >
              <Pill left={mock.pillLeft} />
            </span>
          )}
          {leaveButton}
          <RoomChip code={formatRoomCode(code)} link={shareUrl} />
          <ThemeToggle />
        </div>
        {(mock.phase === "note" || mock.phase === "morph") && <Note innerRef={mockNote} />}
        {mock.phase && mock.pillLeft !== null && (
          <PillPhone left={mock.pillLeft} innerRef={mockPhonePill} hidden={mock.phase === "note"} />
        )}
      </header>
      <main className={inDraw ? "flex min-h-0 flex-1 flex-col" : "flex flex-col"}>
        {state.reconnecting && (
          <p
            role="status"
            className="mt-4 self-center rounded-full bg-blue-tint px-4 py-1.5 text-sm font-bold text-blue-ink"
          >
            Reconnecting…
          </p>
        )}

        {inLobby ? (
          <Lobby
            booth={booth}
            picker={
              <ActivityPicker
                activities={LOBBY_ACTIVITIES}
                mine={shown.picks[state.you.role]}
                theirs={partner ? shown.picks[partnerRole] : null}
                myColour={myPalette.colour}
                partnerColour={partnerPalette.colour}
                partnerName={partnerName}
                onPick={(id) => onActivity(id as ActivityId)}
                ready={{ me: shown.ready[state.you.role], partner: shown.ready[partnerRole] }}
                clash={shown.clash}
                you={state.you.role}
                onReady={(r) => ready(r)}
                roll={shown.roll}
                clockOffset={state.clockOffset}
                onRandom={onRandom}
                headingRef={stepHeading}
              />
            }
          />
        ) : (
          // The activity (it stays on screen if your partner drops out: #20 P9, #19 P11): the videos on the
          // left, the steps on the right (stacked on a phone).
          <>
            {!inColourMatch && !inSuit && !inDialed && !inStacked && !inDraw && (
              <h1 className="sr-only">Your photobooth</h1>
            )}
            {inDraw && shown.doodle ? (
              <Suspense fallback={null}>
                <DoodleStep
                  setup={{
                    code,
                    you: state.you.role,
                    page: shown.doodle.page,
                    connection: doodle?.connection ?? null,
                  }}
                  create={doodle?.create}
                  partnerName={partnerName || state.booth.names[partnerRole] || ""}
                  colours={{ mine: myPalette, theirs: partnerPalette }}
                  // The real call tiles, each in the box the layout gives it (#80 P2).
                  cameras={{ you: selfTile({ fill: true }), partner: partnerTile({ fill: true }) }}
                  headingRef={stepHeading}
                />
              </Suspense>
            ) : inStacked ? (
              <Stacked
                booth={shown}
                you={state.you.role}
                myName={state.you.name}
                partnerName={partnerName}
                present={!!partner}
                clockOffset={state.clockOffset}
                colours={{ mine: myPalette, theirs: partnerPalette }}
                // You on the left, your partner on the right, portrait (as Dialed In).
                cameras={{ you: selfTile({ fill: true }), partner: partnerTile({ fill: true }) }}
                headingRef={stepHeading}
                {...stacked}
              />
            ) : inDialed ? (
              <DialedIn
                booth={shown}
                you={state.you.role}
                myName={state.you.name}
                partnerName={partnerName}
                present={!!partner}
                clockOffset={state.clockOffset}
                colours={{ mine: myPalette, theirs: partnerPalette }}
                // You on the left, your partner on the right, portrait (as Colour Match).
                cameras={{ you: selfTile({ fill: true }), partner: partnerTile({ fill: true }) }}
                headingRef={stepHeading}
                {...dialedIn}
              />
            ) : inSuit ? (
              <SuitYourself
                booth={shown}
                you={state.you.role}
                myName={state.you.name}
                partnerName={partnerName}
                present={!!partner}
                clockOffset={state.clockOffset}
                colours={{ mine: myPalette, theirs: partnerPalette }}
                // You on the left, your partner on the right, portrait (as Colour Match).
                cameras={{ you: selfTile({ fill: true }), partner: partnerTile({ fill: true }) }}
                headingRef={stepHeading}
                onTable={setSuitTable}
                {...suitYourself}
              />
            ) : inColourMatch ? (
              <ColourMatch
                booth={shown}
                you={state.you.role}
                myName={state.you.name}
                partnerName={partnerName}
                present={!!partner}
                clockOffset={state.clockOffset}
                colours={{ mine: myPalette, theirs: partnerPalette }}
                // You on the left, your partner on the right (#25), portrait, on every screen.
                cameras={{ you: selfTile({ fill: true }), partner: partnerTile({ fill: true }) }}
                headingRef={stepHeading}
                {...colourMatch}
              />
            ) : shown.step === "style" || shown.step === "done" ? (
              <StyleStep
                booth={shown}
                photos={shoot.photos}
                you={state.you.role}
                partnerName={partner?.name ?? lastPartnerName}
                partnerHas={shoot.partnerHas}
                headingRef={stepHeading}
                onFrame={onFrame}
                alone={!partner}
                onReady={onReady}
                onLobby={onLobby}
                changes={changes}
                cameras={tiles({ fill: true })}
                fileDeps={{
                  ...(shootDeps?.makeCard ? { makeCard: shootDeps.makeCard } : {}),
                  ...(shootDeps?.saveFile ? { saveFile: shootDeps.saveFile } : {}),
                }}
              />
            ) : shown.step === "pick" ? (
              <PickStep
                booth={shown}
                colours={
                  {
                    [state.you.role]: myPalette.colour,
                    [partnerRole]: partnerPalette.colour,
                  } as { host: string; guest: string }
                }
                photos={shoot.photos}
                you={state.you.role}
                partnerName={partnerName}
                partnerHas={shoot.partnerHas}
                linkDown={linkDown}
                headingRef={stepHeading}
                onMove={onMovePhoto}
                onReady={(ready) => onReady(ready, shown.pick)}
                changes={changes}
                cameras={tiles({ fill: true })}
              />
            ) : shown.step === "shoot" && shown.shoot.screen !== "get-ready" ? (
              <TheShoot
                state={state}
                shown={shown}
                shoot={shoot}
                tiles={tiles}
                headingRef={stepHeading}
                controls={null}
                cameraOn={call.camera}
                partnerName={partnerName}
                onSwapSides={onSwapSides}
                onReady={onReady}
                onStop={() => onStopShoot("stop")}
                changes={changes}
                stoppedLine={stoppedLine}
              />
            ) : shown.step === "shoot" ? (
              // Get ready (#30 P25): the title over the cameras; the cameras centred on the page; one row of controls
              // under them (the settings, Ready in the middle, Swap sides); the photos in a column on the right.
              <section aria-label="Booth" data-testid="get-ready-cameras" className="mt-4 w-full">
                <div
                  data-testid="panel-title-row"
                  className="grid min-h-9 grid-cols-[1fr_auto_1fr] items-center"
                >
                  <div />
                  <h2
                    ref={stepHeading}
                    tabIndex={-1}
                    className="text-center text-2xl font-black tracking-tight outline-none"
                  >
                    Get ready
                  </h2>
                  <div />
                </div>
                <p className="mt-1 text-center text-sm text-ink-soft">
                  {photoCount(shown.layout)} photos,{" "}
                  {shown.shoot.oneByOne
                    ? `taken when you're ready, ${shown.shoot.timer}s countdown`
                    : `one every ${shown.shoot.timer} seconds`}
                </p>
                <ShootColumns
                  booth={shown}
                  maxHeight={GET_READY_CAMERAS_HEIGHT}
                  cameras={
                    <PhotoFrame booth={shown} tiles={tiles} maxHeight={GET_READY_CAMERAS_HEIGHT} />
                  }
                  controls={
                    <ControlsRow
                      left={<ShootSettingsBar booth={shown} onChange={onSetShoot} />}
                      middle={
                        <>
                          <ReadyBox
                            you={state.you.role}
                            ready={shown.ready}
                            partnerName={partnerName}
                            onReady={onReady}
                            label="Ready"
                            disabled={!call.camera || !videoUp}
                          />
                          {!call.camera ? (
                            <p className="text-center text-sm text-pink-ink">
                              Turn on your camera to take photos
                            </p>
                          ) : (
                            !videoUp && (
                              <p className="text-center text-sm text-ink-soft">
                                Waiting for the video to connect…
                              </p>
                            )
                          )}
                        </>
                      }
                      right={<SwapSidesButton onSwap={onSwapSides} />}
                    />
                  }
                  photos={
                    <div data-testid="get-ready-photos">
                      <PhotoSlots
                        booth={shown}
                        photos={shoot.photos}
                        you={state.you.role}
                        partnerName={partnerName}
                        column
                      />
                    </div>
                  }
                  below={changes}
                />
              </section>
            ) : (
              // Layout (#30 P24), like the lobby: the cameras on top, the chooser under them.
              <div className="mx-auto mt-6 flex w-full flex-col items-center">
                <div
                  data-testid="layout-cameras"
                  className="w-full"
                  style={{ maxWidth: `max(calc(${LAYOUT_CAMERAS_HEIGHT} * 8 / 3 + 1rem), 47rem)` }}
                >
                  {booth}
                </div>
                <div className="w-full max-w-5xl">
                  <LayoutChooser
                    booth={state.booth}
                    you={state.you.role}
                    partnerName={partnerName}
                    together={!!partner}
                    myColour={myPalette.colour}
                    partnerColour={partnerPalette.colour}
                    onChoose={onChooseLayout}
                    headingRef={stepHeading}
                    changes={changes}
                    ready={
                      <ReadyBox
                        you={state.you.role}
                        ready={state.booth.ready}
                        partnerName={partnerName}
                        onReady={onReady}
                        label="Select"
                        pressedLabel="Deselect"
                        selected={
                          layoutCopy(state.booth.layouts?.[partnerRole] ?? state.booth.layout).name
                        }
                        note={differNote({
                          together: !!partner,
                          mine: state.booth.layouts[state.you.role],
                          theirs: state.booth.layouts[partnerRole],
                          theirName: layoutCopy(state.booth.layouts[partnerRole]).name,
                          partnerReady: state.booth.ready[partnerRole],
                          clash: state.booth.clash,
                          partnerName,
                          onGo: () => onChooseLayout(state.booth.layouts[partnerRole]),
                        })}
                      />
                    }
                  />
                </div>
              </div>
            )}
          </>
        )}

        {/* Joined / left: obvious on screen (the partner's name tag), so only read aloud (screen readers). */}
        <p role="status" className="sr-only" data-testid="room-status">
          {partner
            ? `${partner.name || "Your partner"} is here!`
            : "Waiting for your partner to join…"}
        </p>

        {/* (The shoot screen shows it itself.) */}
        {!partner && !(shown.step === "shoot" && shown.shoot.screen !== "get-ready") && stoppedLine}

        {state.notice && (
          <p role="alert" className="mt-4 text-center text-sm font-medium text-pink-ink">
            {state.notice}
          </p>
        )}
      </main>
    </div>
  );
}

/**
 * The lobby (#20 P1, P4; #30 P13–P17): your cameras, big; under them the picker (the activities on the left, your
 * pick and Ready on the right).
 */
function Lobby({ booth, picker }: { booth: ReactNode; picker: ReactNode }) {
  return (
    <div className="mx-auto mt-6 flex w-full flex-col items-center">
      <h1 className="sr-only">Your room</h1>
      <div data-testid="lobby-cameras" className="w-full" style={{ maxWidth: LOBBY_CAMERAS_WIDTH }}>
        {booth}
      </div>
      {/* #67 P3: the cards as wide as the cameras, never narrower than before (64rem: 1,024 px). */}
      <div className="w-full" style={{ maxWidth: `max(${LOBBY_CAMERAS_WIDTH}, 64rem)` }}>
        {picker}
      </div>
    </div>
  );
}

/** The shoot itself (#17 P10–P17): the cameras centred, the countdown over them, the photos under them. */
function TheShoot({
  state,
  shown,
  shoot,
  tiles,
  headingRef,
  controls,
  cameraOn,
  partnerName,
  onSwapSides,
  onReady,
  onStop,
  changes,
  stoppedLine,
}: {
  state: Extract<RoomState, { phase: "in-room" }>;
  shown: Extract<RoomState, { phase: "in-room" }>["booth"];
  shoot: ReturnType<typeof useShoot>;
  tiles: (shape: TileShape) => ReactNode;
  headingRef: React.Ref<HTMLHeadingElement>;
  controls: ReactNode;
  cameraOn: boolean;
  partnerName: string;
  onSwapSides: () => void;
  onReady: (ready: boolean) => void;
  onStop: () => void;
  changes: ReactNode;
  stoppedLine: ReactNode;
}) {
  const count = photoCount(shown.layout);
  const done = shown.shoot.screen === "done";
  const [big, setBig] = useState<number | null>(null);
  // The big photo closes when the shoot carries on (either of you pressed Snap / Continue): #32 P46.
  const runStart = shown.shoot.run?.startedAt ?? null;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (runStart !== null) setBig(null);
  }, [runStart]);
  // Stopping (#32 P46, #34 P5): your countdown freezes at once and the stop goes to the room at once; the room
  // keeps every photo whose moment has come (#34 P6), so the newest one is never dropped. Stop and looking at a
  // photo both do this.
  const [stopping, setStopping] = useState<number | null>(null);
  useEffect(() => {
    // (A new run, or the room's stop arriving, ends it.)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setStopping(null);
  }, [runStart]);
  const stopKeepingNewest = () => {
    if (!run || stopping === runStart) return;
    setStopping(runStart);
    onStop();
  };
  const frozen = stopping !== null && stopping === runStart;
  // As of now (a countdown whose photo has just been taken is over here at once, before the room says so).
  const run = shown.shoot.run;
  const countingDown = shoot.secondsLeft !== null && shoot.secondsLeft <= 3;
  const said = shoot.justTaken
    ? "Photo taken"
    : countingDown
      ? `Photo ${shoot.nextNumber} of ${count} in 3`
      : "";
  return (
    <section aria-label="Booth" className="mx-auto mt-4 w-full">
      {/* Shaped like Get ready's title row and line, so the cameras stay exactly where they were (#30 P41). */}
      <div className="grid min-h-9 grid-cols-[1fr_auto_1fr] items-center">
        <div />
        <h2
          ref={headingRef}
          tabIndex={-1}
          // (Read as "Photo 1 of 6": "1/6" can be read as a fraction or a date; review.)
          aria-label={done ? undefined : `Photo ${shoot.nextNumber} of ${count}`}
          className="text-center text-2xl font-black tracking-tight outline-none"
        >
          {done ? `All ${count} photos taken` : `${shoot.nextNumber}/${count}`}
        </h2>
        <div />
      </div>
      {/* Get ready's line, kept empty so nothing moves (#30 P41); the countdown bar sits in it (#32 P23). */}
      <p className="mt-1 min-h-5" />
      {/* The cameras centred (#17 P10, #30 P25); the controls under them; the photos on their right. */}
      <ShootColumns
        booth={shown}
        maxHeight={SHOOT_CAMERAS_HEIGHT}
        cameras={
          <div data-testid="shoot-stage" className="relative">
            <PhotoFrame booth={shown} tiles={tiles} maxHeight={SHOOT_CAMERAS_HEIGHT}>
              <CountdownOverlay
                secondsLeft={run && !frozen ? shoot.secondsLeft : null}
                msLeft={run && !frozen ? shoot.msLeft : null}
                totalMs={secondsPerPhoto(shown.shoot) * 1000}
                photoAt={shoot.nextAt}
                flash={shoot.flash}
              />
            </PhotoFrame>
          </div>
        }
        controls={
          <>
            <div role="group" aria-label="Shoot controls">
              <ControlsRow
                left={null}
                middle={
                  // The shoot button never disappears: Stop while a countdown runs; else Snap / Continue /
                  // Ready.
                  run && shoot.secondsLeft === null ? (
                    // In the second after the last photo of a run (until it counts): greyed, never Stop.
                    <ReadyBox
                      you={state.you.role}
                      ready={shown.ready}
                      partnerName={partnerName}
                      onReady={onReady}
                      label={shown.shoot.oneByOne ? "Snap" : "Continue"}
                      disabled
                    />
                  ) : run ? (
                    <button
                      type="button"
                      className={`${button.secondary} h-11 min-w-32 justify-center`}
                      onClick={stopKeepingNewest}
                      disabled={frozen}
                    >
                      Stop
                    </button>
                  ) : (
                    <ReadyBox
                      you={state.you.role}
                      ready={shown.ready}
                      partnerName={partnerName}
                      onReady={(r) => {
                        if (r) setBig(null);
                        onReady(r);
                      }}
                      label={done ? "Ready" : shown.shoot.oneByOne ? "Snap" : "Continue"}
                      disabled={!done && !cameraOn}
                    />
                  )
                }
                right={
                  <SwapSidesButton
                    onSwap={onSwapSides}
                    // From the "1" (the room refuses a swap in the last second before a photo).
                    disabled={
                      !!run &&
                      ((shoot.secondsLeft !== null && shoot.secondsLeft <= 1) ||
                        !canSwap(shown, shoot.now))
                    }
                  />
                }
              />
              {controls}
            </div>
            {stoppedLine}
          </>
        }
        photos={
          <div data-testid="shoot-photos">
            <PhotoSlots
              booth={shown}
              photos={shoot.photos}
              you={state.you.role}
              partnerName={partnerName}
              selected={big}
              onSelect={(i) => {
                // Looking at a photo during a Timed run stops it, like Stop (#32 P46).
                if (run && !shown.shoot.oneByOne) stopKeepingNewest();
                setBig((b) => (b === i ? null : i));
              }}
              column
            />
          </div>
        }
        right={
          big !== null && (
            // The photo you clicked, beside the cameras: smaller than them, big enough to see (#30 P41).
            <div data-testid="shoot-big">
              <BigPhoto
                booth={shown}
                photos={shoot.photos}
                index={big}
                you={state.you.role}
                partnerName={partnerName}
                width="min(100%, 24rem)"
              />
            </div>
          )
        }
      />
      {changes}
      <p role="status" aria-label="Shoot" className="sr-only">
        {said}
      </p>
    </section>
  );
}

/**
 * The shoot's layout (#30 P25): the cameras in the middle column (so they're centred on the page), the controls
 * under them, the photos in the right-hand column; on a phone, all stacked.
 */
function ShootColumns({
  booth,
  maxHeight,
  cameras,
  controls,
  photos,
  right,
  below,
}: {
  booth: Extract<RoomState, { phase: "in-room" }>["booth"];
  maxHeight: string;
  cameras: ReactNode;
  controls: ReactNode;
  photos: ReactNode;
  /** The photo you clicked, beside the cameras (#30 P41). */
  right?: ReactNode;
  below?: ReactNode;
}) {
  // The cameras' width: as tall as allowed, in the photo's shape, leaving the side columns room for the photos.
  const width = `min(${frameWidth(booth, maxHeight)
    .replace(/^min\(100%, /, "")
    .replace(/\)$/, "")}, calc(100vw - 42rem))`;
  return (
    <div
      className="mt-4 grid items-start gap-x-6 gap-y-3 lg:grid-cols-[minmax(0,1fr)_var(--cams)_minmax(0,1fr)]"
      style={{ ["--cams" as string]: width }}
    >
      <div className="order-last min-w-0 lg:order-none lg:flex lg:justify-end">{photos}</div>
      <div className="min-w-0">
        {cameras}
        {controls}
        {below}
      </div>
      <div className="min-w-0">{right}</div>
    </div>
  );
}

/**
 * A row of controls under the cameras (#30 P25): three columns, the main button exactly in the middle (under the
 * cameras' centre), the others on either side of it.
 */
function ControlsRow({
  left,
  middle,
  right,
}: {
  left: ReactNode;
  middle: ReactNode;
  right: ReactNode;
}) {
  return (
    <div
      data-testid="shoot-controls"
      // (From 640 px the middle is one fixed width, so Snap / Stop / Not ready never push Swap sides about: #32
      // P21. On a phone the row wraps instead, never wider than the screen; review.)
      className="mt-5 flex flex-wrap items-start justify-center gap-3 sm:grid sm:grid-cols-[1fr_10rem_1fr]"
    >
      <div className="flex justify-end">{left}</div>
      <div className="flex max-w-full min-w-0 flex-col items-center gap-1 text-center [&_[role=status]]:max-w-full [&_[role=status]]:truncate">
        {middle}
      </div>
      <div className="flex justify-start">{right}</div>
    </div>
  );
}
