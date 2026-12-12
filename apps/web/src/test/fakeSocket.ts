import type { ServerMessage } from "@magnolia/shared";

type WithoutClock<M> = M extends { at: number } ? Omit<M, "at"> & { at?: number } : M;
/** A server message; tests may leave out the room's clock (`at`), which the fake fills in. */
export type ServerMessageWithoutClock = WithoutClock<ServerMessage>;

/**
 * A pretend WebSocket for unit tests: records what the website sends, and lets the test play the server
 * (open, send messages, close with a code).
 */
export class FakeSocket extends EventTarget {
  static all: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];

  constructor(readonly url: string) {
    super();
    FakeSocket.all.push(this);
  }

  static latest(): FakeSocket {
    const s = FakeSocket.all.at(-1);
    if (!s) throw new Error("No socket was opened");
    return s;
  }

  static reset() {
    FakeSocket.all = [];
  }

  /** Messages the website sent, parsed (pings left out). */
  get messages(): Array<Record<string, unknown>> {
    return this.sent
      .filter((m) => m !== "ping")
      .map((m) => JSON.parse(m) as Record<string, unknown>);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code = 1000) {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code }));
  }

  // --- the test plays the server ---

  serverOpen() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }

  /** Plays a server message; a welcome or booth update without the room's clock (`at`) gets "now". */
  serverSend(message: ServerMessageWithoutClock | string) {
    const withClock =
      typeof message !== "string" &&
      (message.type === "welcome" || message.type === "booth") &&
      !("at" in message && typeof message.at === "number")
        ? { ...message, at: Date.now() }
        : message;
    const data = typeof withClock === "string" ? withClock : JSON.stringify(withClock);
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }

  serverClose(code: number, reason = "") {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code, reason }));
  }
}

/** Timers the test runs by hand (so reconnect delays don't need real waiting). */
export function manualTimers() {
  let next = 1;
  const pending = new Map<number, { fn: () => void; ms: number }>();
  return {
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      pending.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id: unknown) => {
      pending.delete(id as number);
    },
    /** Delays of the timers currently waiting. */
    delays: () => [...pending.values()].map((t) => t.ms),
    /** Runs every waiting timer with this delay (e.g. a reconnect). */
    run(ms: number) {
      for (const [id, t] of [...pending]) {
        if (t.ms === ms) {
          pending.delete(id);
          t.fn();
        }
      }
    },
  };
}
