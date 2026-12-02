"use client";

import { formatRoomCode } from "@magnolia/shared";
import { ArrowLeft, Check, Copy, Pencil, Share2 } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { button, input } from "@/components/ui/styles";
import { MAX_NAME_LENGTH, saveDisplayName, useDisplayName } from "./displayName";

const noop = () => () => {};

/** True only in the browser (false during server rendering), without a hydration mismatch. */
function useIsBrowser() {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}

/**
 * The booth room. For now it only shows the code/link and a waiting state; connecting to your partner
 * (realtime server + video) comes in the next PRs.
 */
export function RoomView({ code }: { code: string }) {
  const isBrowser = useIsBrowser();
  const shareUrl = isBrowser
    ? `${window.location.origin}/photobooth/${code}`
    : `/photobooth/${code}`;
  const canShare = isBrowser && typeof navigator.share === "function";
  const name = useDisplayName();

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-5 py-10 sm:py-14">
      <Link href="/photobooth" className={`${button.ghost} -ml-2 self-start`}>
        <ArrowLeft className="size-4" /> Leave booth
      </Link>

      <section className="mt-6 text-center">
        <p className="text-sm font-semibold text-ink-soft">Your booth code</p>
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

      <section aria-label="Booth" className="mt-10 grid grid-cols-2 gap-4">
        <VideoPlaceholder accent="pink" label={name ? `You (${name})` : "You"} />
        <VideoPlaceholder accent="blue" label="Partner" waiting />
      </section>

      <p role="status" className="mt-6 text-center font-hand text-2xl">
        Waiting for your partner to join…
      </p>
      <p className="mt-1 text-center text-xs text-ink-soft">
        Live video and connecting arrive in the next update.
      </p>

      <div className="mt-8 flex justify-center">
        <NameEditor name={name} />
      </div>
    </div>
  );
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={button.secondary}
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

function VideoPlaceholder({
  accent,
  label,
  waiting,
}: {
  accent: "pink" | "blue";
  label: string;
  waiting?: boolean;
}) {
  const ring = accent === "pink" ? "border-pink" : "border-blue";
  const tag = accent === "pink" ? "bg-pink-tint text-pink-ink" : "bg-blue-tint text-blue-ink";
  return (
    <div
      className={`relative grid aspect-[4/3] place-items-center rounded-md border-2 bg-paper/80 ${ring} ${waiting ? "border-dashed" : ""}`}
    >
      <span className="font-hand text-xl text-ink-soft">
        {waiting ? "waiting…" : "camera comes next"}
      </span>
      <span
        className={`absolute bottom-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-sm border border-ink px-2 py-0.5 text-xs font-semibold ${tag}`}
      >
        {label}
      </span>
    </div>
  );
}

function NameEditor({ name }: { name: string }) {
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
        saveDisplayName(draft);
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
