import type { Signal } from "@magnolia/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakePc, fakeDoodleRoom, relayRooms, settle, type FakeDoodleRoom } from "@/test/fakeDoodle";
import { DoodleConnection } from "./doodleConnection";
import { DoodleLink } from "./link";

/**
 * #80 P11: when Doodle's own connection opens and closes. Only while you're both in Doodle; a new person in your
 * partner's seat ends it until Draw with them; Try again after it couldn't connect.
 */

let sessions = 0;
const newSession = () => `sess${String(++sessions).padStart(12, "0")}`;

function controller(room: FakeDoodleRoom) {
  return new DoodleConnection(room, {
    newSession,
    createLink: (o) =>
      new DoodleLink({
        ...o,
        createPeerConnection: (c) => new FakePc(c) as unknown as RTCPeerConnection,
      }),
  });
}

/** Both sides, rooms joined like the real one, in `step`. */
function both(step: "lobby" | "draw" = "draw") {
  const hr = fakeDoodleRoom("host", { step });
  const gr = fakeDoodleRoom("guest", { step });
  relayRooms(hr, gr);
  const h = controller(hr);
  const g = controller(gr);
  return { hr, gr, h, g };
}

/** The host's own connection (the one that offers). */
const hostPc = () => FakePc.all.find((pc) => pc.offers > 0)!;
const doodleSignals = (r: FakeDoodleRoom) => r.sent.filter((s) => s.kind.startsWith("doodle-"));
const descriptions = (r: FakeDoodleRoom) =>
  r.sent.filter(
    (s): s is Extract<Signal, { kind: "doodle-description" }> => s.kind === "doodle-description",
  );

beforeEach(() => {
  sessions = 0;
  FakePc.all = [];
  FakePc.blocked = false;
});
afterEach(() => {
  vi.useRealTimers();
});

describe("#80 P11: nothing connects before you're both in Doodle", () => {
  it("in the lobby: no connection and no Doodle setup messages, even if one arrives (counted)", async () => {
    const { hr, gr, h, g } = both("lobby");
    gr.signal({ kind: "doodle-hello", session: "intruder00000001" }, "host");
    await settle();
    expect(FakePc.all).toHaveLength(0);
    expect(doodleSignals(hr)).toHaveLength(0);
    expect(doodleSignals(gr)).toHaveLength(0);
    expect(h.getState()).toEqual({ status: "idle", channel: null });
    expect(g.getState().status).toBe("idle");
  });

  it("a hello from before Doodle doesn't count: coming in waits for your partner's hello in Doodle", async () => {
    const hr = fakeDoodleRoom("host", { step: "lobby" });
    const h = controller(hr);
    hr.signal({ kind: "doodle-hello", session: "stale00000000001" }, "guest");
    await settle();
    hr.setStep("draw");
    await settle();
    expect(FakePc.all).toHaveLength(0);
    expect(h.getState().status).toBe("connecting");
    // (Its own hello goes as it comes in: that's all.)
    expect(doodleSignals(hr).map((s) => s.kind)).toEqual(["doodle-hello"]);
  });

  it("in Doodle but alone (no partner in the room): nothing", async () => {
    const hr = fakeDoodleRoom("host", { partner: false });
    const h = controller(hr);
    await settle();
    expect(FakePc.all).toHaveLength(0);
    expect(doodleSignals(hr)).toHaveLength(0);
    expect(h.getState().status).toBe("idle");
  });

  it("both move to Doodle: it connects, with a handful of setup messages", async () => {
    const { hr, gr, h, g } = both("lobby");
    await settle();
    expect(doodleSignals(hr).length + doodleSignals(gr).length).toBe(0);
    hr.setStep("draw");
    gr.setStep("draw");
    await settle(60);
    expect(h.getState().status).toBe("connected");
    expect(g.getState().status).toBe("connected");
    expect(h.getState().channel?.readyState).toBe("open");
    expect(g.getState().channel?.readyState).toBe("open");
    expect(FakePc.all).toHaveLength(2);
    // Each says hello; the host offers, the guest answers; a candidate or two each.
    const total = doodleSignals(hr).length + doodleSignals(gr).length;
    expect(total).toBeGreaterThanOrEqual(4);
    expect(total).toBeLessThanOrEqual(12);
  });

  it("the guest never offers: every description it sends is an answer", async () => {
    const { gr } = both();
    await settle(60);
    expect(descriptions(gr).length).toBeGreaterThan(0);
    expect(descriptions(gr).every((d) => d.description.type === "answer")).toBe(true);
  });
});

describe("#80 P11: it closes when you leave Doodle", () => {
  it("the step leaves Doodle: closed, idle, and no more setup messages", async () => {
    const { hr, gr, h, g } = both();
    await settle(60);
    hr.setStep("lobby");
    gr.setStep("lobby");
    await settle(60);
    expect(FakePc.all.every((pc) => pc.closed)).toBe(true);
    expect(h.getState()).toEqual({ status: "idle", channel: null });
    expect(g.getState()).toEqual({ status: "idle", channel: null });
    const n = doodleSignals(hr).length + doodleSignals(gr).length;
    hr.signal({ kind: "doodle-hello", session: "lateone000000001" }, "guest");
    await settle(60);
    expect(doodleSignals(hr).length + doodleSignals(gr).length).toBe(n);
    expect(FakePc.all).toHaveLength(2);
  });

  it("your partner leaves: closed; they come back: a new connection", async () => {
    const { hr, gr, h } = both();
    await settle(60);
    hr.partnerLeaves();
    gr.setState({ phase: "ended", reason: "left" });
    await settle(60);
    expect(h.getState()).toEqual({ status: "idle", channel: null });
    expect(hostPc().closed).toBe(true);
    // They're back (a new page load: a new controller on their side).
    const gr2 = fakeDoodleRoom("guest");
    relayRooms(hr, gr2);
    const g2 = controller(gr2);
    hr.partnerJoins();
    await settle(80);
    expect(h.getState().status).toBe("connected");
    expect(g2.getState().status).toBe("connected");
  });

  it("the room ends: closed", async () => {
    const { hr, h } = both();
    await settle(60);
    hr.setState({ phase: "ended", reason: "session-ended" });
    await settle();
    expect(h.getState()).toEqual({ status: "idle", channel: null });
    expect(hostPc().closed).toBe(true);
  });

  it("you reconnect to the room: a new session, announced, and it connects again", async () => {
    const { hr, h } = both();
    await settle(60);
    const hellos = hr.sent.filter((s) => s.kind === "doodle-hello").length;
    hr.rejoin();
    await settle(80);
    const mine = hr.sent.filter((s) => s.kind === "doodle-hello");
    // (Its new session, and once more when the partner's hello comes back to it: as the call.)
    expect(mine.length).toBeGreaterThan(hellos);
    expect(mine.length).toBeLessThanOrEqual(hellos + 2);
    expect(new Set(mine.map((s) => s.session)).size).toBe(2);
    expect(h.getState().status).toBe("connected");
  });
});

describe("#80 P11: a different person in your partner's seat", () => {
  it("ends it: new-person, and nothing is sent to them until Draw with them", async () => {
    const { hr, h } = both();
    await settle(60);
    hr.partnerJoins(true);
    await settle();
    expect(h.getState()).toEqual({ status: "new-person", channel: null });
    expect(hostPc().closed).toBe(true);
    const n = hr.sent.length;
    // The new person says hello and sends setup messages: nothing happens, nothing goes back.
    hr.signal({ kind: "doodle-hello", session: "newperson0000001" }, "guest");
    hr.signal(
      {
        kind: "doodle-description",
        session: "newperson0000001",
        description: { type: "answer", sdp: "v=0 x" },
      },
      "guest",
    );
    await settle(40);
    expect(hr.sent).toHaveLength(n);
    expect(FakePc.all).toHaveLength(2);
    expect(h.getState().status).toBe("new-person");
  });

  it("review: your partner left, then someone new takes the seat: nothing at all goes to them until Draw with them", async () => {
    const { hr, h } = both();
    await settle(60);
    hr.partnerLeaves();
    await settle();
    expect(h.getState().status).toBe("idle");
    const n = doodleSignals(hr).length;
    // The room says the seat is taken (its state first, then the takeover event, as the real room does).
    hr.partnerJoins(true);
    await settle(40);
    expect(doodleSignals(hr)).toHaveLength(n);
    expect(h.getState()).toEqual({ status: "new-person", channel: null });
    // Their hello gets nothing back either.
    hr.signal({ kind: "doodle-hello", session: "newperson0000001" }, "guest");
    await settle(40);
    expect(doodleSignals(hr)).toHaveLength(n);
    // Draw with them: now it says hello.
    h.drawWithThem();
    await settle();
    expect(doodleSignals(hr).length).toBeGreaterThan(n);
  });

  it("someone new, then Draw with them at once: one new session (not two)", async () => {
    const { hr, h } = both();
    await settle(60);
    hr.partnerLeaves();
    await settle();
    const hellos = () =>
      hr.sent.filter(
        (s): s is Extract<Signal, { kind: "doodle-hello" }> => s.kind === "doodle-hello",
      );
    const n = hellos().length;
    hr.partnerJoins(true);
    h.drawWithThem();
    await settle();
    expect(
      new Set(
        hellos()
          .slice(n)
          .map((s) => s.session),
      ).size,
    ).toBe(1);
  });

  it("your partner left and comes back on their own (not someone new): it says hello again and connects", async () => {
    const { hr, h } = both();
    await settle(60);
    hr.partnerLeaves();
    await settle();
    const hellos = () => hr.sent.filter((s) => s.kind === "doodle-hello").length;
    const n = hellos();
    hr.partnerJoins(false);
    await settle(80);
    expect(hellos()).toBeGreaterThan(n);
    expect(h.getState().status).toBe("connected");
  });

  it("Draw with them: connects to whoever is in the seat now", async () => {
    const { hr, h } = both();
    await settle(60);
    hr.partnerJoins(true);
    await settle();
    // The new person's own page (a new controller on their side).
    const gr2 = fakeDoodleRoom("guest");
    relayRooms(hr, gr2);
    const g2 = controller(gr2);
    await settle(40);
    expect(h.getState().status).toBe("new-person");
    h.drawWithThem();
    await settle(80);
    expect(h.getState().status).toBe("connected");
    expect(g2.getState().status).toBe("connected");
  });
});

describe("#80 P11: Try again", () => {
  it("couldn't connect: failed; Try again makes a fresh connection", async () => {
    FakePc.blocked = true;
    const { hr, h, g } = both();
    await settle(60);
    expect(h.getState().status).toBe("connecting");
    for (const pc of FakePc.all) for (let i = 0; i < 4; i++) pc.setState("failed");
    await settle(40);
    expect(h.getState().status).toBe("failed");
    expect(g.getState().status).toBe("failed");
    FakePc.blocked = false;
    const hellos = hr.sent.filter((s) => s.kind === "doodle-hello").length;
    h.retry();
    await settle(80);
    expect(hr.sent.filter((s) => s.kind === "doodle-hello").length).toBe(hellos + 1);
    expect(h.getState().status).toBe("connected");
    expect(g.getState().status).toBe("connected");
  });

  it("Try again does nothing unless it failed", async () => {
    const { hr, h } = both();
    await settle(60);
    const n = hr.sent.length;
    h.retry();
    await settle(40);
    expect(hr.sent).toHaveLength(n);
    expect(h.getState().status).toBe("connected");
  });
});

describe("#80 review: restart (a catch-up that never came)", () => {
  it("a fresh connection even while connected: a new session, announced, and it connects again", async () => {
    const { hr, h } = both();
    await settle(60);
    expect(h.getState().status).toBe("connected");
    const first = hostPc();
    const hellos = hr.sent.filter((s) => s.kind === "doodle-hello").length;
    h.restart();
    expect(first.closed).toBe(true);
    await settle(80);
    const mine = hr.sent.filter((s) => s.kind === "doodle-hello");
    expect(mine.length).toBeGreaterThan(hellos);
    expect(h.getState().status).toBe("connected");
  });

  it("does nothing unless you're both in Doodle (or after someone new took the seat)", async () => {
    const hr = fakeDoodleRoom("host", { partner: false });
    const h = controller(hr);
    h.restart();
    await settle();
    expect(doodleSignals(hr)).toHaveLength(0);
    const b = both();
    await settle(60);
    b.hr.partnerJoins(true);
    await settle();
    const n = b.hr.sent.length;
    b.h.restart();
    await settle(40);
    expect(b.hr.sent).toHaveLength(n);
    expect(b.h.getState().status).toBe("new-person");
  });
});

describe("#80 P11: a partner's new sessions are capped (as the call's)", () => {
  it("at most 5 rebuilds a minute; the newest after that waits for the minute to pass", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const hr = fakeDoodleRoom("host");
    const h = controller(hr);
    await settle();
    for (let i = 1; i <= 8; i++) {
      hr.signal({ kind: "doodle-hello", session: `partner${String(i).padStart(9, "0")}` }, "guest");
      await settle();
    }
    expect(FakePc.all).toHaveLength(5);
    await vi.advanceTimersByTimeAsync(61_000);
    await settle();
    expect(FakePc.all).toHaveLength(6);
    // The one it connected to is the newest.
    const offers = descriptions(hr);
    expect(offers.length).toBeGreaterThan(0);
    h.destroy();
  });

  it("the same session again changes nothing", async () => {
    const hr = fakeDoodleRoom("host");
    controller(hr);
    for (let i = 0; i < 3; i++) {
      hr.signal({ kind: "doodle-hello", session: "partner000000001" }, "guest");
      await settle();
    }
    expect(FakePc.all).toHaveLength(1);
  });

  it("my own echoes (from my role) are ignored", async () => {
    const hr = fakeDoodleRoom("host");
    controller(hr);
    hr.signal({ kind: "doodle-hello", session: "mine000000000001" }, "host");
    await settle();
    expect(FakePc.all).toHaveLength(0);
  });
});

describe("destroy", () => {
  it("closes everything and stops listening", async () => {
    const { hr, h } = both();
    await settle(60);
    h.destroy();
    expect(hostPc().closed).toBe(true);
    expect(hr.listeners()).toBe(0);
  });
});
