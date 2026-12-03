import type { ServerMessage } from "@magnolia/shared";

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

  serverSend(message: ServerMessage | string) {
    const data = typeof message === "string" ? message : JSON.stringify(message);
    this.dispatchEvent(Object.assign(new Event("message"), { data }));
  }

  serverClose(code: number) {
    this.readyState = 3;
    this.dispatchEvent(Object.assign(new Event("close"), { code }));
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
