"use client";

import { formatRoomCode, type LayoutId, type Peer, type Role } from "@magnolia/shared";
import { ArrowLeft, Check, Copy, Pencil, RefreshCw, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { button, input } from "@/components/ui/styles";
import { problemMessage } from "@/features/rooms/api";
import type { ConnectionDeps, RoomState } from "@/features/rooms/connection";
import { Turnstile } from "@/features/rooms/Turnstile";
import { useRoomConnection } from "@/features/rooms/useRoomConnection";
import type { CallController, CallDeps, CallState } from "@/features/call/call";
import { CallControls, PartnerTile, SelfTile } from "@/features/call/CallTiles";
import { useCall } from "@/features/call/useCall";
import { useSpeaking } from "@/features/call/speaking";
import { MAX_NAME_LENGTH, saveDisplayName, useDisplayName } from "./displayName";
import {
  LayoutPicker,
  ReadyBox,
  STEP_LABEL,
  StepsBar,
  SwapSidesButton,
  boothChangeText,
} from "./LayoutStep";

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
}

/**
 * The booth room: connects to the realtime server, shows the code to share, who's here, the live video call,
 * and (for the host) Refresh room.
 */
export function RoomView({ code, connectionDeps, callDeps }: Props) {
  const router = useRouter();
  const name = useDisplayName();
  const { state, connection } = useRoomConnection(code, {
    ...connectionDeps,
    getName: () => name,
  });
  const { call, controller } = useCall(connection, callDeps);

  // The host refreshed the room: go to the new code (the seat key is already saved).
  const movedTo = state.phase === "moved" ? state.code : null;
  useEffect(() => {
    if (movedTo) router.replace(`/photobooth/${movedTo}`);
  }, [movedTo, router]);

  const leave = () => {
    connection.leave();
    router.push("/photobooth");
  };

  return (
    <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-5 py-10 sm:py-14">
      {state.phase === "in-room" ? null : (
        <Link href="/photobooth" className={`${button.ghost} -ml-2 self-start`}>
          <ArrowLeft className="size-4" /> Photobooth
        </Link>
      )}

      {state.phase === "in-room" ? (
        <InRoom
          code={code}
          state={state}
          name={name}
          onRename={(next) => connection.setName(saveDisplayName(next))}
          onRefresh={() => connection.refresh()}
          onChooseLayout={(layout) => connection.setLayout(layout)}
          onSwapSides={() => connection.swapSides()}
          onReady={(ready) => connection.setReady(ready)}
          onStepBack={() => connection.stepBack()}
          onLeave={leave}
          call={call}
          callController={controller}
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
  if (state.phase === "checking" || state.phase === "connecting" || state.phase === "moved") {
    return (
      <Centered>
        <p role="status" className="font-hand text-3xl">
          {state.phase === "moved" ? "Moving to your new booth…" : "Opening the booth…"}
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
  "room-refreshed": "This booth was refreshed",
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
      removed: {
        title: "The host refreshed this booth",
        text: "You've been removed. If that was a mistake, ask them for the new code.",
        actions: joinAnother,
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
/**
 * Each person's colour: their tile's border and speaking glow. For now the host is pink and the guest blue;
 * when people can pick their own colour, this becomes the colour they picked.
 */
export function personColor(role: Role): string {
  return role === "host" ? "var(--color-pink)" : "var(--color-blue)";
}

function InRoom({
  code,
  state,
  name,
  onRename,
  onRefresh,
  onChooseLayout,
  onSwapSides,
  onReady,
  onStepBack,
  onLeave,
  call,
  callController,
}: {
  code: string;
  state: Extract<RoomState, { phase: "in-room" }>;
  name: string;
  onRename: (name: string) => void;
  onRefresh: () => void;
  onChooseLayout: (layout: LayoutId) => void;
  onSwapSides: () => void;
  onReady: (ready: boolean) => void;
  onStepBack: () => void;
  onLeave: () => void;
  call: CallState;
  callController: CallController | null;
}) {
  const isBrowser = useIsBrowser();
  const shareUrl = isBrowser
    ? `${window.location.origin}/photobooth/${code}`
    : `/photobooth/${code}`;
  const canShare = isBrowser && typeof navigator.share === "function";
  const [confirmRefresh, setConfirmRefresh] = useState(false);
  const partner: Peer | undefined = state.peers[0];
  const partnerRole: Role = state.you.role === "host" ? "guest" : "host";
  const isHost = state.you.role === "host";
  const youSpeaking = useSpeaking(call.local, call.audio);
  // A new step: keyboard focus goes to its heading (the button you pressed is gone).
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const shownStep = useRef(state.booth.step);
  useEffect(() => {
    if (shownStep.current === state.booth.step) return;
    shownStep.current = state.booth.step;
    stepHeading.current?.focus();
  }, [state.booth.step]);
  const partnerSpeaking = useSpeaking(call.remote, call.audio);

  const selfTile = (
    <SelfTile
      call={call}
      controller={callController}
      accent={ACCENT[state.you.role]}
      color={personColor(state.you.role)}
      label={name ? `You (${name})` : "You"}
      speaking={youSpeaking}
      role={state.you.role}
    />
  );
  const partnerTile = (
    <PartnerTile
      call={call}
      controller={callController}
      accent={ACCENT[partnerRole]}
      color={personColor(partnerRole)}
      partnerName={partner ? partner.name : null}
      present={!!partner}
      speaking={!!partner && partnerSpeaking}
      role={partnerRole}
    />
  );

  const booth = (
    <section aria-label="Booth">
      <div className="grid grid-cols-2 gap-4">
        {/* Like a real photobooth: the same order on both screens (the room's), host on the left to start. */}
        {state.booth.left === state.you.role ? (
          <>
            {selfTile}
            {partnerTile}
          </>
        ) : (
          <>
            {partnerTile}
            {selfTile}
          </>
        )}
      </div>
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        <CallControls call={call} controller={callController} inline />
      </div>
    </section>
  );

  const leaveButton = (
    <button type="button" onClick={onLeave} className={`${button.ghost} -ml-2`}>
      <ArrowLeft className="size-4" /> Leave booth
    </button>
  );

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        {leaveButton}
        {partner && (
          <div data-testid="booth-chip" className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-ink-soft">Booth</span>
            <span className="font-mono font-bold tracking-widest">{formatRoomCode(code)}</span>
            <CopyButton text={formatRoomCode(code)} label="Copy code" small />
            <CopyButton text={shareUrl} label="Copy link" small />
          </div>
        )}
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

        {partner ? (
          // Both here: a small code chip; the videos on the left, the steps on the right (stacked on a phone).
          <>
            <h1 className="sr-only">Your photobooth</h1>
            <div className="mt-6 flex justify-center">
              <StepsBar current={STEP_LABEL[state.booth.step]} />
            </div>
            <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]">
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
                      Choose your layout
                    </h2>
                    <LayoutPicker booth={state.booth} onChoose={onChooseLayout} />
                    {/* Who changed what: obvious on screen, so only read aloud (screen readers). */}
                    <p role="status" aria-label="Booth changes" className="sr-only">
                      {boothChangeText(
                        state.booth,
                        state.boothChangedBy,
                        state.boothChange,
                        state.you.role,
                        partner.name,
                      )}
                    </p>
                    {/* Ready sits at the bottom, level with the video buttons. */}
                    <div className="mt-auto">
                      <ReadyBox
                        you={state.you.role}
                        ready={state.booth.ready}
                        partnerName={partner.name}
                        onReady={onReady}
                      />
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-4 text-center">
                    <h2 ref={stepHeading} tabIndex={-1} className="font-hand text-2xl outline-none">
                      The shoot is coming next
                    </h2>
                    <p className="text-sm text-ink-soft">
                      This step arrives in the next update. Go back to change your layout.
                    </p>
                    <SwapSidesButton onSwap={onSwapSides} />
                    {/* (announced to screen readers: "Sam swapped sides") */}
                    <p role="status" aria-label="Booth changes" className="sr-only">
                      {boothChangeText(
                        state.booth,
                        state.boothChangedBy,
                        state.boothChange,
                        state.you.role,
                        partner.name,
                      )}
                    </p>
                    <button type="button" className={button.secondary} onClick={onStepBack}>
                      <ArrowLeft className="size-4" /> Back
                    </button>
                  </div>
                )}
              </section>
            </div>
          </>
        ) : (
          // Alone: invite your partner (the big code), your camera in the middle.
          <div className="mx-auto w-full max-w-3xl">
            <section className="mt-6 text-center">
              <h1 className="text-sm font-semibold text-ink-soft">Your booth code</h1>
              <p
                className="mt-2 inline-block rounded-md border-[1.5px] border-ink bg-paper px-6 py-3 font-mono text-4xl font-bold tracking-[0.25em] shadow-[4px_4px_0_0_var(--color-ink)] sm:text-5xl"
                data-testid="room-code"
              >
                {formatRoomCode(code)}
              </p>

              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <CopyButton text={formatRoomCode(code)} label="Copy code" />
                <CopyButton text={shareUrl} label="Copy link" />
                {canShare && (
                  <button
                    type="button"
                    className={button.secondary}
                    onClick={() => {
                      navigator
                        .share({ title: "Join my Magnolia photobooth", url: shareUrl })
                        .catch(() => {}); // user closed the share sheet
                    }}
                  >
                    <Share2 className="size-4" /> Share
                  </button>
                )}
              </div>
              <p className="mt-3 text-sm break-all text-ink-soft">{shareUrl}</p>
            </section>
            <div className="mt-10">{booth}</div>
          </div>
        )}

        {/* Joined / left: obvious on screen (the partner's name tag), so only read aloud (screen readers). */}
        <p role="status" className="sr-only" data-testid="room-status">
          {partner
            ? `${partner.name || "Your partner"} is here!`
            : "Waiting for your partner to join…"}
        </p>

        {state.notice && (
          <p role="alert" className="mt-4 text-center text-sm font-medium text-pink-ink">
            {state.notice}
          </p>
        )}

        <div className="mt-8 flex flex-col items-center gap-4">
          <NameEditor name={name} onSave={onRename} />
          {isHost && (
            <button type="button" className={button.ghost} onClick={() => setConfirmRefresh(true)}>
              <RefreshCw className="size-3.5" /> Refresh room
            </button>
          )}
        </div>

        <Dialog
          open={confirmRefresh}
          onClose={() => setConfirmRefresh(false)}
          title="Refresh room?"
          description="Use this if your code was shared with someone it shouldn't have been."
        >
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>
              Everyone else is removed
              {partner ? `, including ${partner.name || "your partner"}` : ""}.
            </li>
            <li>The old code stops working straight away.</li>
            <li>You get a new code to send your partner.</li>
          </ul>
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              className={button.secondary}
              onClick={() => setConfirmRefresh(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className={button.primary}
              onClick={() => {
                setConfirmRefresh(false);
                onRefresh();
              }}
            >
              Refresh room
            </button>
          </div>
        </Dialog>
      </main>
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

function NameEditor({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  if (!editing) {
    return (
      <p className="flex items-center gap-2 text-sm">
        <span className="text-ink-soft">Your partner sees you as</span>
        <span className="font-semibold">{name || "Partner"}</span>
        <button
          type="button"
          className={button.ghost}
          onClick={() => {
            setDraft(name);
            setEditing(true);
          }}
        >
          <Pencil className="size-3.5" /> {name ? "Edit name" : "Add name"}
        </button>
      </p>
    );
  }

  return (
    <form
      className="flex w-full max-w-sm items-center gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(draft);
        setEditing(false);
      }}
    >
      <label htmlFor="room-name" className="sr-only">
        Your name
      </label>
      <input
        id="room-name"
        className={input}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        maxLength={MAX_NAME_LENGTH}
        placeholder="e.g. Alex"
        autoFocus
        autoComplete="nickname"
      />
      <button type="submit" className={button.primary}>
        Save
      </button>
      <button type="button" className={button.ghost} onClick={() => setEditing(false)}>
        Cancel
      </button>
    </form>
  );
}
