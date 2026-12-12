import { afterEach, describe, expect, it, vi } from "vitest";
import { checkRoom, createRoom, formatWait, problemMessage, takeJoinPass } from "./api";

const fetchMock = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", fetchMock);
afterEach(() => fetchMock.mockReset());

const reply = (status: number, body: unknown) =>
  fetchMock.mockResolvedValueOnce(
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
  );

describe("createRoom", () => {
  it("sends the device ID and bot-check token, returns the code and seat key", async () => {
    reply(201, { code: "ABCDEF", seatKey: "k".repeat(43) });
    expect(await createRoom("tok")).toEqual({ ok: true, code: "ABCDEF", seatKey: "k".repeat(43) });

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://127.0.0.1:8787/rooms");
    const body = JSON.parse(init!.body as string) as Record<string, string>;
    expect(body.turnstileToken).toBe("tok");
    expect(body.deviceId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
  });

  it("remembers that this tab may join the new room straight away (once)", async () => {
    reply(201, { code: "GHJKLM", seatKey: "k".repeat(43) });
    await createRoom("tok");
    expect(takeJoinPass("GHJKLM")).toBe(true);
    expect(takeJoinPass("GHJKLM")).toBe(false);
  });

  it("passes on the server's reason and details", async () => {
    reply(429, { error: "too-many-rooms", message: "x", retryAfterSeconds: 3600 });
    expect(await createRoom("tok")).toEqual({
      ok: false,
      problem: "too-many-rooms",
      attemptsLeft: undefined,
      retryAfterSeconds: 3600,
    });
  });

  it("no answer at all → unreachable; a strange answer → unknown", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    expect(await createRoom("tok")).toEqual({ ok: false, problem: "unreachable" });
    reply(201, { code: 5 });
    expect(await createRoom("tok")).toEqual({ ok: false, problem: "unknown" });
    reply(500, "<html>oops</html>");
    expect(await createRoom("tok")).toEqual({ ok: false, problem: "unknown" });
  });
});

describe("checkRoom", () => {
  it("open → ok, and a join pass for that room", async () => {
    reply(200, { status: "open" });
    expect(await checkRoom("NPQRST")).toEqual({ ok: true });
    expect(fetchMock.mock.calls[0]![0]).toBe("http://127.0.0.1:8787/rooms/NPQRST/check");
    expect(takeJoinPass("NPQRST")).toBe(true);
  });

  it("only sends a bot-check token when given one", async () => {
    reply(200, { status: "open" });
    await checkRoom("ABCDEF");
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string)).not.toHaveProperty(
      "turnstileToken",
    );
    reply(200, { status: "open" });
    await checkRoom("ABCDEF", "tok");
    expect(JSON.parse(fetchMock.mock.calls[1]![1]!.body as string)).toHaveProperty(
      "turnstileToken",
      "tok",
    );
  });

  it("a wrong code reports attempts left (and gives no pass)", async () => {
    reply(404, { error: "room-not-found", message: "x", attemptsLeft: 2 });
    expect(await checkRoom("UVWXYZ")).toMatchObject({ problem: "room-not-found", attemptsLeft: 2 });
    expect(takeJoinPass("UVWXYZ")).toBe(false);
  });
});

describe("join passes", () => {
  it("expire before the server's 2-minute pass does", async () => {
    reply(200, { status: "open" });
    await checkRoom("ABCDEF");
    expect(takeJoinPass("ABCDEF", Date.now() + 91_000)).toBe(false);
  });
});

describe("problemMessage: plain-English reasons", () => {
  it("counts down wrong codes from 3 (changed by #32 P6: no full stops, 'tries')", () => {
    const msg = (attemptsLeft: number) =>
      problemMessage({ problem: "room-not-found", attemptsLeft });
    expect(msg(4)).toBe("No room with that code, check with your partner");
    expect(msg(3)).toBe("No room with that code, check with your partner (3 tries left)");
    expect(msg(1)).toBe("No room with that code, check with your partner (1 try left)");
  });

  it("old links to an ended booth explain what happened (no attempts mentioned)", () => {
    expect(problemMessage({ problem: "room-ended" })).toMatch(/^This room has ended/);
    expect(problemMessage({ problem: "room-ended" })).not.toMatch(/attempt/);
    expect(problemMessage({ problem: "room-ended" })).not.toMatch(/tries|try left/); // (#32 P6's word)
  });

  it("says how long to wait when the server says", () => {
    expect(problemMessage({ problem: "too-many-attempts", retryAfterSeconds: 900 })).toBe(
      "Too many tries. Try again in 15 minutes.",
    );
    expect(problemMessage({ problem: "too-many-attempts" })).toBe(
      "Too many tries. Try again later.",
    );
  });

  it("#40 P1: a room that's been very busy says when to come back", () => {
    expect(problemMessage({ problem: "room-busy", retryAfterSeconds: 1200 })).toBe(
      "This room has been very busy. Please come back in 20 minutes.",
    );
    expect(problemMessage({ problem: "room-busy" })).toBe(
      "This room has been very busy. Please come back later.",
    );
  });

  it("#40 P5: the brake says the local time it opens again (00:00 UTC)", () => {
    const now = Date.UTC(2030, 0, 1, 18, 30);
    vi.spyOn(Date, "now").mockReturnValue(now);
    const at = new Date(Date.UTC(2030, 0, 2)).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
    expect(problemMessage({ problem: "busy-today", retryAfterSeconds: 5.5 * 3600 })).toBe(
      `Magnolia is very busy today. Please try again after ${at}.`,
    );
    expect(problemMessage({ problem: "busy-today" })).toBe(
      "Magnolia is very busy today. Please try again later.",
    );
    vi.restoreAllMocks();
  });

  it("has a message for every reason", () => {
    for (const problem of [
      "room-full",
      "too-many-rooms",
      "too-many-connections",
      "bot-check-failed",
      "challenge-required",
      "unreachable",
      "not-configured",
      "bad-request",
      "unknown",
    ] as const) {
      expect(problemMessage({ problem })).toMatch(/\w/);
    }
  });

  it("formats waits simply", () => {
    expect(formatWait(1)).toBe("1 second");
    expect(formatWait(42)).toBe("42 seconds");
    expect(formatWait(61)).toBe("2 minutes");
    expect(formatWait(7200)).toBe("2 hours");
  });
});
