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
} from "@magnolia/shared";
import { ArrowLeft, Check, Copy, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { Dialog } from "@/components/ui/Dialog";
import { button } from "@/components/ui/styles";
import { problemMessage } from "@/features/rooms/api";
import type { ConnectionDeps, RoomState } from "@/features/rooms/connection";
import { Turnstile } from "@/features/rooms/Turnstile";
import {
  connectCursors,
  ownCursor,
  toShare,
  type CursorChannelLike,
  type CursorSender,
  type Position,
} from "@/features/rooms/cursor";
import { ActivityRow } from "@/features/activities/ActivityRow";
import { useRoomConnection } from "@/features/rooms/useRoomConnection";
import type { CallController, CallDeps, CallState } from "@/features/call/call";
import { PartnerTile, SelfTile, type Palette, type TileShape } from "@/features/call/CallTiles";
import { useCall } from "@/features/call/useCall";
import { useSpeaking } from "@/features/call/speaking";
import { saveDisplayName, useDisplayName } from "./displayName";
import { PickStep } from "./PickStep";
import { StyleStep } from "./StyleStep";
import type { PhotoChannelLike } from "./photoExchange";
import {
  LayoutPicker,
  ReadyBox,
  STEP_LABEL,
  StepsBar,
  SwapSidesButton,
  boothChangeText,
} from "./LayoutStep";
import {
  CountdownOverlay,
  GetReadyPanel,
  PhotoFrame,
  PhotoSlots,
  BigPhoto,
  frameWidth,
  stoppedText,
  useShoot,
  type ShootDeps,
} from "./ShootStep";

const noop = () => () => {};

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
}

/**
 * The booth room: connects to the realtime server, shows the code to share, who's here, the live video call,
 * and the photobooth steps. You change your name from your own name tag.
 */
export function RoomView({ code, connectionDeps, callDeps, shootDeps }: Props) {
  const router = useRouter();
  const name = useDisplayName();
  const { state, connection } = useRoomConnection(code, {
    ...connectionDeps,
    getName: () => name,
  });
  const { call, controller } = useCall(connection, callDeps);

  const leave = () => {
    connection.leave();
    router.push("/photobooth");
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col min-[1440px]:max-w-[1360px] px-5 py-10 sm:py-14">
      {state.phase === "in-room" ? null : (
        <Link href="/photobooth" className={`${button.ghost} -ml-2 self-start`}>
          <ArrowLeft className="size-4" /> Photobooth
        </Link>
      )}

      {state.phase === "in-room" ? (
        <InRoom
          code={code}
          state={state}
          onRename={(next) => connection.setName(saveDisplayName(next))}
          onColour={(colour) => connection.setColour(colour)}
          onActivity={(activity) => connection.setActivity(activity)}
          onChooseLayout={(layout) => connection.setLayout(layout)}
          onSwapSides={() => connection.swapSides()}
          onReady={(ready, card) => connection.setReady(ready, card)}
          onMovePhoto={(slot, photo, was) => connection.setPick(slot, photo, was)}
          onFrame={(frame) => connection.setFrame(frame)}
          onStepBack={() => connection.stepBack()}
          onSetShoot={(s) => connection.setShoot(s)}
          onStopShoot={(why) => connection.stopShoot(why)}
          onLeave={leave}
          call={call}
          callController={controller}
          shootDeps={shootDeps}
        />
      ) : (
        <RoomStatus
          state={state}
          onRetry={() => connection.start()}
          onSolve={(t) => connection.solveChallenge(t)}
        />
      )}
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
        <p role="status" className="font-hand text-3xl">
          Opening the booth…
        </p>
      </Centered>
    );
  }
  if (state.phase === "challenge") {
    return (
      <Centered>
        <h1 className="font-hand text-5xl font-bold">One quick check</h1>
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

const FAILED_TITLES: Partial<Record<string, string>> = {
  "room-not-found": "No booth here",
  "room-ended": "This booth has ended",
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
      Create a new booth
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
        title: FAILED_TITLES[state.failure?.problem ?? ""] ?? "Can't join this booth",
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
          ) : (
            <>
              {createNew}
              {joinAnother}
            </>
          ),
      },
      "seat-taken": {
        title: "Your seat was taken",
        text: "Someone joined this booth from another device while you were away.",
        actions: (
          <>
            {createNew}
            {joinAnother}
          </>
        ),
      },
      "session-ended": {
        title: "This booth has ended",
        text: "Start a new one to keep going.",
        actions: createNew,
      },
      replaced: {
        title: "Open somewhere else",
        text: "You opened this booth in another tab or on another device.",
        actions: (
          <button type="button" onClick={onRetry} className={button.primary}>
            Use it here instead
          </button>
        ),
      },
      left: { title: "You left the booth", text: "", actions: createNew },
      "too-busy": {
        title: "Too much activity",
        text: "This booth received more messages than it allows. Wait a little, then try again.",
        actions: tryAgain,
      },
      unreachable: {
        title: "Lost connection",
        text: "We couldn't reconnect to the booth. Check your internet and try again.",
        actions: tryAgain,
      },
    };
  const c = content[state.reason];
  return (
    <Centered>
      <h1 className="font-hand text-5xl font-bold sm:text-6xl">{c.title}</h1>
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
const SHOOT_CAMERAS_HEIGHT = "44vh";
/**
 * The lobby's cameras (#20 P4): as big as fits under the top bar with the cards and Ready under them (4:3 each),
 * and no wider than the page. The same alone and together.
 */
const LOBBY_CAMERAS_HEIGHT = "calc(100dvh - 25rem)";

function InRoom({
  code,
  state,
  onRename,
  onColour,
  onActivity,
  onChooseLayout,
  onSwapSides,
  onReady,
  onMovePhoto,
  onFrame,
  onStepBack,
  onSetShoot,
  onStopShoot,
  onLeave,
  call,
  callController,
  shootDeps,
}: {
  code: string;
  state: Extract<RoomState, { phase: "in-room" }>;
  onRename: (name: string) => void;
  onColour: (colour: ColourId) => void;
  onActivity: (activity: ActivityId) => void;
  onChooseLayout: (layout: LayoutId) => void;
  onSwapSides: () => void;
  /** On Pick, with the card you saw (#18 P8). */
  onReady: (ready: boolean, card?: Array<number | null>) => void;
  onMovePhoto: (slot: number, photo: number | null, was: number | null) => void;
  onFrame: (frame: Frame) => void;
  onStepBack: () => void;
  onSetShoot: (settings: ShootSettings) => void;
  onStopShoot: (why: "stop" | "camera-off" | "connection") => void;
  onLeave: () => void;
  call: CallState;
  callController: CallController | null;
  shootDeps?: ShootDeps;
}) {
  const isBrowser = useIsBrowser();
  const shareUrl = isBrowser
    ? `${window.location.origin}/photobooth/${code}`
    : `/photobooth/${code}`;
  const canShare = isBrowser && typeof navigator.share === "function";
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
    clockOffset: state.clockOffset,
    // (Not paused while reconnecting: the room decides which photos count, for both of you; #17 P23.)
    canTake: call.camera,
    // (The browser's data channel: the parts the exchange uses.)
    channel: call.photoChannel as unknown as PhotoChannelLike | null,
    ...(shootDeps ? { deps: shootDeps } : {}),
  });
  const shown = shoot.shown;
  const screenKey = `${shown.step}:${shown.step === "shoot" ? shown.shoot.screen : ""}`;
  const shownScreen = useRef(screenKey);
  useEffect(() => {
    if (shownScreen.current === screenKey) return;
    shownScreen.current = screenKey;
    stepHeading.current?.focus();
  }, [screenKey]);

  // Mid-shoot, your camera going off, or the video connection to your partner failing, stops it (#17 P20).
  const running = !!state.booth.shoot.run;
  const cameraWasOn = useRef(call.camera);
  useEffect(() => {
    if (running && cameraWasOn.current && !call.camera) onStopShoot("camera-off");
    cameraWasOn.current = call.camera;
  }, [running, call.camera, onStopShoot]);
  useEffect(() => {
    if (running && call.link === "failed") onStopShoot("connection");
  }, [running, call.link, onStopShoot]);

  // The lobby (#20): where you meet, set your name and colour, and choose what to do.
  const inLobby = shown.step === "lobby";
  // Each person's colour (#20 P15): yours as you just clicked it (until the room answers), else the room's.
  const myColour: ColourId =
    state.colourWish ?? colourOf(state.booth.colours[state.you.role], state.you.role).id;
  const partnerColour = state.booth.colours[partnerRole];
  const myPalette: Palette = colourOf(myColour);
  // (Before they've arrived: never shown in your colour, review.)
  const partnerPalette: Palette = colourOf(
    partnerColour ?? arrivalColour(partnerRole, undefined, myColour),
  );
  const [colourOpen, setColourOpen] = useState(false);
  if (colourOpen && !inLobby) setColourOpen(false); // (the activity started: no more colour changes)
  const ready = (r: boolean, card?: Array<number | null>) => {
    setColourOpen(false); // Ready closes the colour panel (#20 P12)
    onReady(r, card);
  };
  const who = (partner?.name ?? lastPartnerName) || "Your partner";
  const cursor = useCursors(call.cursorChannel);

  const selfTile = (shape?: TileShape) => (
    <SelfTile
      {...shape}
      call={call}
      controller={callController}
      accent={ACCENT[state.you.role]}
      palette={myPalette}
      label={state.you.name ? `You (${state.you.name})` : "You"}
      speaking={youSpeaking}
      role={state.you.role}
      // Your name and colour are set in the lobby only (#20 P10).
      rename={inLobby ? { name: state.you.name, onSave: onRename } : undefined}
      colourPicker={
        inLobby
          ? {
              current: myColour,
              partner: partnerColour,
              partnerName: partner?.name ?? lastPartnerName,
              open: colourOpen,
              onOpenChange: setColourOpen,
              onChoose: onColour,
            }
          : undefined
      }
    />
  );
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
      <button type="button" onClick={() => setAskLeave(true)} className={`${button.ghost} -ml-2`}>
        <ArrowLeft className="size-4" /> Leave room
      </button>
      <Dialog open={askLeave} onClose={() => setAskLeave(false)} title="Leave the room?">
        <p className="text-sm text-ink-soft">
          You can come back with the code while the room is open; your photos stay in this browser.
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

  return (
    <div
      data-testid="room-page"
      className="relative flex flex-1 flex-col"
      // Your own pointer, in your colour (#20 P18): an arrow, a hand over buttons (see globals.css).
      style={
        {
          cursor: ownCursor(myPalette.colour, "arrow"),
          "--hand-cursor": ownCursor(myPalette.colour, "hand"),
        } as React.CSSProperties
      }
      onPointerMove={(e) => cursor.move(e)}
      onPointerLeave={(e) => cursor.leave(e)}
    >
      {/* The top bar on every room screen (#20 P5): Leave room; the steps (in an activity); Room and the code. */}
      <header className="flex flex-wrap items-center justify-between gap-3 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        {leaveButton}
        {!inLobby ? (
          <div className="order-last flex w-full justify-center lg:order-none lg:w-auto">
            <StepsBar
              current={STEP_LABEL[shown.step as Exclude<typeof shown.step, "lobby">]}
              onBack={
                // Back only from Get ready before any photo (never from Pick or later: #18 P9).
                shown.step === "shoot" &&
                shown.shoot.screen === "get-ready" &&
                shown.shoot.photos.length === 0
                  ? onStepBack
                  : undefined
              }
            />
          </div>
        ) : (
          <span className="hidden lg:block" />
        )}
        <div
          data-testid="booth-chip"
          className="flex flex-wrap items-center gap-2 text-sm lg:justify-self-end"
        >
          <span className="font-semibold text-ink-soft">Room</span>
          <CodeButton code={formatRoomCode(code)} />
          {/* Copy link only in the lobby: that's where you invite your partner (#20 P5). */}
          {inLobby && <CopyButton text={shareUrl} label="Copy link" small />}
          {inLobby && canShare && (
            <button
              type="button"
              className={`${button.ghost} px-2 py-1 text-xs`}
              onClick={() => {
                navigator.share({ title: "Join my Magnolia room", url: shareUrl }).catch(() => {}); // user closed the share sheet
              }}
            >
              <Share2 className="size-4" /> Share
            </button>
          )}
        </div>
      </header>
      <main className="flex flex-col">
        {state.reconnecting && (
          <p
            role="status"
            className="mt-4 self-center rounded-md border-[1.5px] border-ink bg-blue-tint px-3 py-1.5 text-sm font-semibold"
          >
            Reconnecting…
          </p>
        )}

        {inLobby ? (
          <Lobby
            booth={booth}
            camerasHeight={LOBBY_CAMERAS_HEIGHT}
            chosen={shown.activity}
            onChoose={onActivity}
            together={!!partner}
            you={state.you.role}
            ready={shown.ready}
            partnerName={partnerName}
            onReady={(r) => ready(r)}
            headingRef={stepHeading}
          />
        ) : (
          // The activity (it stays on screen if your partner drops out: #20 P9, #19 P11): the videos on the
          // left, the steps on the right (stacked on a phone).
          <>
            <h1 className="sr-only">Your photobooth</h1>
            {shown.step === "style" || shown.step === "done" ? (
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
                photos={shoot.photos}
                you={state.you.role}
                partnerName={partnerName}
                partnerHas={shoot.partnerHas}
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
              // Get ready: Back above the cameras (top left), the photo slots under them, all in one column
              // (the panel on the right can't push them down; it keeps its own height).
              <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem] min-[1440px]:grid-cols-[minmax(0,1fr)_24rem]">
                <section
                  aria-label="Booth"
                  data-testid="get-ready-cameras"
                  className="flex flex-col"
                >
                  <PhotoFrame booth={shown} tiles={tiles} maxHeight={GET_READY_CAMERAS_HEIGHT} />
                  {/* Under the cameras, where it is during the shoot too. */}
                  <div className="mt-3 flex justify-center">
                    <SwapSidesButton onSwap={onSwapSides} />
                  </div>
                  <div
                    data-testid="get-ready-photos"
                    className="mx-auto w-full"
                    style={{ width: frameWidth(shown, GET_READY_CAMERAS_HEIGHT) }}
                  >
                    <PhotoSlots
                      booth={shown}
                      photos={shoot.photos}
                      you={state.you.role}
                      partnerName={partnerName}
                    />
                  </div>
                </section>
                <section
                  aria-label="Steps"
                  className="mx-auto flex w-full max-w-md flex-col gap-3 rounded-md border-[1.5px] border-ink/15 bg-paper/80 p-3 xl:mt-10 xl:max-w-none xl:self-start"
                >
                  <GetReadyPanel
                    booth={shown}
                    you={state.you.role}
                    partnerName={partnerName}
                    cameraOn={call.camera}
                    headingRef={stepHeading}
                    onChange={onSetShoot}
                    onReady={onReady}
                    onBack={shown.shoot.photos.length === 0 ? onStepBack : undefined}
                    changes={changes}
                  />
                </section>
              </div>
            ) : (
              <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem] min-[1440px]:grid-cols-[minmax(0,1fr)_24rem]">
                {booth}
                <section
                  aria-label="Steps"
                  className="mx-auto flex w-full max-w-md flex-col gap-2 rounded-md border-[1.5px] border-ink/15 bg-paper/80 p-3 xl:max-w-none xl:overflow-y-auto xl:[contain:size]"
                >
                  {state.booth.step === "layout" ? (
                    <>
                      <h2
                        ref={stepHeading}
                        tabIndex={-1}
                        className="text-center font-hand text-xl outline-none"
                      >
                        Choose layout
                      </h2>
                      <LayoutPicker booth={state.booth} onChoose={onChooseLayout} />
                      {changes}
                      {/* Ready sits at the bottom, level with the video buttons. */}
                      <div className="mt-auto">
                        <ReadyBox
                          you={state.you.role}
                          ready={state.booth.ready}
                          partnerName={partnerName}
                          onReady={onReady}
                          label="Select"
                          pressedLabel="Deselect"
                        />
                      </div>
                    </>
                  ) : null}
                </section>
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
      {partner && cursor.partnerAt && (
        // (Clipped to the page, so an arrow at its very edge can't make it scroll.)
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          <PartnerCursor at={cursor.partnerAt} colour={partnerPalette.colour} />
        </div>
      )}
    </div>
  );
}

/**
 * The cursors (#20 P19, P20) over the direct connection's cursor channel: your moves go to your partner (at most 30
 * a second, only a mouse or trackpad), and theirs come back as `partnerAt` (null: hidden).
 */
function useCursors(channel: RTCDataChannel | null) {
  const [partnerAt, setPartnerAt] = useState<Position | null>(null);
  const sender = useRef<CursorSender | null>(null);
  useEffect(() => {
    if (!channel) return;
    const cursors = connectCursors(channel as unknown as CursorChannelLike, setPartnerAt);
    sender.current = cursors.sender;
    return () => {
      cursors.stop();
      sender.current = null;
      setPartnerAt(null);
    };
  }, [channel]);
  return {
    partnerAt: channel ? partnerAt : null,
    move(e: ReactPointerEvent<HTMLElement>) {
      const r = e.currentTarget.getBoundingClientRect();
      sender.current?.move({ ...toShare(e.clientX, e.clientY, r), pointerType: e.pointerType });
    },
    leave(e: ReactPointerEvent<HTMLElement>) {
      if (e.pointerType === "mouse") sender.current?.out();
    },
  };
}

/** Your partner's pointer: an arrow in their colour (the room's), no name, moving smoothly (#20 P19). */
function PartnerCursor({ at, colour }: { at: Position; colour: string }) {
  return (
    <div
      data-testid="partner-cursor"
      aria-hidden="true"
      className="pointer-events-none absolute z-50 transition-[left,top] duration-75 ease-linear"
      style={{ left: `${at.x * 100}%`, top: `${at.y * 100}%` }}
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        className="-translate-x-[3px] -translate-y-[2px]"
      >
        <path
          d="M3 2l7 19 2.6-7.4L20 11z"
          fill={colour}
          stroke="#1f1b24"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/**
 * The lobby (#20 P1–P4): your cameras, big; "What shall we do?" and the activities in a row under them; Ready
 * (together), or the line about inviting your partner (alone).
 */
function Lobby({
  booth,
  camerasHeight,
  chosen,
  onChoose,
  together,
  you,
  ready,
  partnerName,
  onReady,
  headingRef,
}: {
  booth: ReactNode;
  camerasHeight: string;
  chosen: ActivityId;
  onChoose: (id: ActivityId) => void;
  together: boolean;
  you: Role;
  ready: { host: boolean; guest: boolean };
  partnerName: string;
  onReady: (ready: boolean) => void;
  headingRef: React.Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="mx-auto mt-5 flex w-full flex-col items-center">
      <h1 className="sr-only">Your room</h1>
      <div
        data-testid="lobby-cameras"
        className="w-full"
        // (Never smaller than today's cameras on a short screen: review.)
        style={{ maxWidth: `max(calc(${camerasHeight} * 8 / 3 + 1rem), 47rem)` }}
      >
        {booth}
      </div>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="mt-4 text-center font-hand text-2xl outline-none"
      >
        What shall we do?
      </h2>
      <div className="w-full max-w-3xl">
        <ActivityRow chosen={chosen} onChoose={onChoose} />
      </div>
      {together ? (
        <ReadyBox you={you} ready={ready} partnerName={partnerName} onReady={onReady} />
      ) : (
        <p className="mt-1 text-sm text-ink-soft">
          Send your partner the code or the link (top right) to start.
        </p>
      )}
    </div>
  );
}

/**
 * The room's code, which is also how you copy it (#20 P6): click it and it says "Copied!" for 2 s. Its name for
 * screen readers is "Copy code HEP-EQS".
 */
function CodeButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={`Copy code ${code}`}
        title="Copy code"
        className={`${button.ghost} gap-1.5 px-2 py-1`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            // Clipboard blocked; the code is on screen to copy by hand.
          }
        }}
      >
        <span data-testid="room-code" className="font-mono font-bold tracking-widest">
          {code}
        </span>
        {copied ? (
          <Check aria-hidden className="size-4" />
        ) : (
          <Copy aria-hidden className="size-4" />
        )}
      </button>
      <span aria-live="polite" className="text-xs font-semibold text-ink-soft">
        {copied ? "Copied!" : ""}
      </span>
    </>
  );
}

function CopyButton({ text, label, small }: { text: string; label: string; small?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={small ? `${button.ghost} px-2 py-1 text-xs` : button.secondary}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // Clipboard blocked; the code/link are visible on screen to copy by hand.
        }
      }}
    >
      {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
      <span aria-live="polite">{copied ? "Copied!" : label}</span>
    </button>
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
  // As of now (a countdown whose photo has just been taken is over here at once, before the room says so).
  const run = shown.shoot.run;
  const countingDown = shoot.secondsLeft !== null && shoot.secondsLeft <= 3;
  // The cameras and the photos under them share one width: small enough that the photos show without scrolling.
  const width = { width: frameWidth(shown, SHOOT_CAMERAS_HEIGHT) };
  const said = shoot.justTaken
    ? "Photo taken"
    : countingDown
      ? `Photo ${shoot.nextNumber} of ${count} in 3`
      : "";
  return (
    <section aria-label="Booth" className="mx-auto mt-4 w-full">
      <h2 ref={headingRef} tabIndex={-1} className="text-center font-hand text-3xl outline-none">
        {done ? `All ${count} photos taken` : `Photo ${shoot.nextNumber} of ${count}`}
      </h2>
      {/* The cameras centred (#17 P10); no card preview (Pick shows the card). */}
      <div data-testid="shoot-stage" className="relative mx-auto mt-3" style={width}>
        <PhotoFrame booth={shown} tiles={tiles} maxHeight="100vh">
          <CountdownOverlay secondsLeft={run ? shoot.secondsLeft : null} flash={shoot.flash} />
        </PhotoFrame>
      </div>
      <p className="mt-1 min-h-6 text-center text-ink-soft">
        {run && shoot.secondsLeft !== null && !countingDown
          ? `Next photo in ${shoot.secondsLeft}`
          : ""}
      </p>
      <div
        role="group"
        aria-label="Shoot controls"
        className="flex flex-wrap items-start justify-center gap-3"
      >
        <SwapSidesButton
          onSwap={onSwapSides}
          // From the "1" (the room refuses a swap in the last second before a photo).
          disabled={
            !!run &&
            ((shoot.secondsLeft !== null && shoot.secondsLeft <= 1) || !canSwap(shown, shoot.now))
          }
        />
        {/* The shoot button never disappears: Stop while a countdown runs; else Take photo / Continue / Ready. */}
        {run && shoot.secondsLeft === null ? (
          // In the second after the last photo of a run (until it counts): greyed, never Stop (that would drop it).
          <ReadyBox
            you={state.you.role}
            ready={shown.ready}
            partnerName={partnerName}
            onReady={onReady}
            label={shown.shoot.oneByOne ? "Take photo" : "Continue"}
            disabled
          />
        ) : run ? (
          <button
            type="button"
            className={`${button.secondary} h-11 min-w-32 justify-center`}
            onClick={onStop}
          >
            Stop
          </button>
        ) : (
          <ReadyBox
            you={state.you.role}
            ready={shown.ready}
            partnerName={partnerName}
            onReady={onReady}
            label={done ? "Ready" : shown.shoot.oneByOne ? "Take photo" : "Continue"}
            disabled={!done && !cameraOn}
          />
        )}
        {controls}
      </div>
      {stoppedLine}
      {/* The photos, all in one row, under the cameras. */}
      <div className="mx-auto" style={width}>
        <PhotoSlots
          booth={shown}
          photos={shoot.photos}
          you={state.you.role}
          partnerName={partnerName}
          selected={big}
          onSelect={(i) => setBig((b) => (b === i ? null : i))}
        />
      </div>
      {big !== null && (
        // The photo you clicked, as big as the cameras (scroll down to it).
        <BigPhoto
          booth={shown}
          photos={shoot.photos}
          index={big}
          you={state.you.role}
          partnerName={partnerName}
          width={width.width}
        />
      )}
      {changes}
      <p role="status" aria-label="Shoot" className="sr-only">
        {said}
      </p>
    </section>
  );
}
