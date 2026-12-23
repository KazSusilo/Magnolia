import { expect } from "vitest";
import type { DoodleLedger, DoodleMessage } from "../index";

// (The #80 ledger tests' in-memory channel, shared by the #82 ones.)
/** A host and guest joined by an in-memory channel (each way in order; a drop loses what's in flight). */
export class Pair {
  toHost: DoodleMessage[] = [];
  toGuest: DoodleMessage[] = [];
  up = false;
  rejected: string[] = [];
  constructor(
    public host: DoodleLedger,
    public guest: DoodleLedger,
  ) {}
  ledger(side: "host" | "guest") {
    return side === "host" ? this.host : this.guest;
  }
  queue(side: "host" | "guest") {
    return side === "host" ? this.toHost : this.toGuest;
  }
  /** Messages `from` produced, put on the wire to the other side (lost if the channel is down). */
  send(from: "host" | "guest", ms: DoodleMessage[]) {
    if (this.up) this.queue(from === "host" ? "guest" : "host").push(...ms);
  }
  connect() {
    this.up = true;
    this.send("host", this.host.connected(true));
    this.send("guest", this.guest.connected(true));
  }
  drop() {
    this.up = false;
    this.toHost.length = 0;
    this.toGuest.length = 0;
    this.host.connected(false);
    this.guest.connected(false);
  }
  /** Delivers the next message waiting for `to`. */
  deliver(to: "host" | "guest") {
    const m = this.queue(to).shift();
    if (!m) return;
    const me = this.ledger(to);
    if (m.t === "hello") {
      const r = me.onHello(m);
      if (r.sendPage)
        this.send(to, [{ t: "page", p: me.page, seq: me.lastSeq(), size: 1, paper: me.paper() }]);
      this.send(to, r.send);
    } else if (m.t === "page") {
      this.send(to, me.loadPage(m.seq, m.paper));
    } else {
      const r = me.receive(m);
      if (r.rejected) this.rejected.push(r.rejected);
      this.send(to, r.send);
    }
  }
  /** Everything in flight, delivered (host's way first, or in a random interleaving). */
  pump(rnd?: () => number) {
    for (let guard = 0; this.toHost.length || this.toGuest.length; guard++) {
      if (guard > 100_000) throw new Error("the messages never settled");
      const side = !this.toHost.length
        ? "guest"
        : !this.toGuest.length
          ? "host"
          : rnd && rnd() < 0.5
            ? "guest"
            : "host";
      this.deliver(side);
    }
  }
  /** What both screens show, side by side. */
  same() {
    expect(this.host.visible()).toEqual(this.guest.visible());
  }
}
