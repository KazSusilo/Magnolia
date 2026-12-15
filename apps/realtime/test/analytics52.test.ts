import { env, runDurableObjectAlarm } from "cloudflare:test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POSTHOG_CAPTURE_URL, sendBoothEnded } from "../src/stats";
import { SITEVERIFY_URL } from "../src/turnstile";
import { createRoom, joined, person, type Person } from "./helpers";

/**
 * #52 P5 (a booth ID, not the code) and P9 (the server's private summary when a booth ends), written from
 * docs/specs/52-analytics.md before the code. PostHog is a pretend one: what the server asked to send.
 */
const MIN = 60_000;
let posted: Array<{ url: string; body: Record<string, unknown> }>;
let postFails = false;

beforeEach(() => {
  posted = [];
  postFails = false;
  const realFetch = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url === SITEVERIFY_URL) return Response.json({ success: true, hostname: "127.0.0.1" });
    if (url.includes("posthog")) {
      const text = input instanceof Request ? await input.text() : String(init?.body ?? "");
      posted.push({ url, body: JSON.parse(text) as Record<string, unknown> });
      if (postFails) throw new Error("network down");
      return Response.json({ status: 1 });
    }
    return realFetch(input, init);
  });
});
afterEach(() => vi.restoreAllMocks());

async function created(who: Person) {
  const res = await createRoom(who);
  expect(res.status).toBe(201);
  return (await res.json()) as { code: string; seatKey: string; boothId?: string };
}
const roomStub = (code: string) => env.ROOMS.get(env.ROOMS.idFromName(code));
async function until(ok: () => boolean, label: string) {
  for (let i = 0; i < 100 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
  if (!ok()) throw new Error(`never: ${label}`);
}
const settle = () => new Promise((r) => setTimeout(r, 50));

describe("#52 P5: a date is linked by a booth ID, not the code", () => {
  it("made when the booth is created: 16 random letters and digits, given to the creator", async () => {
    const room = await created(person());
    expect(room.boothId).toMatch(/^[a-z0-9]{16}$/);
    expect(room.boothId!.toUpperCase()).not.toContain(room.code);
  });

  it("the same ID in both of your welcomes, with when the booth opened", async () => {
    const hostPerson = person();
    const room = await created(hostPerson);
    const host = await joined(room.code, hostPerson, { seatKey: room.seatKey, name: "Alex" });
    const hw = await host.next("welcome");
    const guest = await joined(room.code, person(), { name: "Sam" });
    const gw = await guest.next("welcome");
    expect(hw.boothId).toBe(room.boothId);
    expect(gw.boothId).toBe(room.boothId);
    expect(typeof gw.openedAt).toBe("number");
    expect(gw.openedAt!).toBeLessThanOrEqual(gw.at);
  });

  it("random: different booths get different IDs (not derived from anything)", async () => {
    const ids = new Set<string>();
    for (let i = 0; i < 5; i++) ids.add((await created(person())).boothId!);
    expect(ids.size).toBe(5);
  });
});

describe("#52 P9: one private booth_ended per booth, from the server", () => {
  async function endedRoom(opts: { guest: boolean }) {
    let now = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const hostPerson = person("198.51.100.77");
    const room = await created(hostPerson);
    const host = await joined(room.code, hostPerson, { seatKey: room.seatKey, name: "Persephone" });
    await host.next("welcome");
    if (opts.guest) {
      const guest = await joined(room.code, person(), { name: "Theodora" });
      await guest.next("welcome");
      guest.send({ type: "leave" });
      await guest.waitForClose();
    }
    host.send({ type: "leave" });
    await host.waitForClose();
    await settle();
    now += 11 * MIN;
    await runDurableObjectAlarm(roomStub(room.code));
    return { room, hostPerson, advance: (ms: number) => (now += ms) };
  }

  it("sent to PostHog's US address with the server's key, the booth's real figures, and nothing personal (changed: the account is in PostHog's US region, the owner, 2026-12-14)", async () => {
    const { room, hostPerson } = await endedRoom({ guest: true });
    await until(() => posted.length > 0, "a booth_ended");
    expect(posted).toHaveLength(1);
    const { url, body } = posted[0]!;
    expect(url).toBe(POSTHOG_CAPTURE_URL);
    expect(url.startsWith("https://us.i.posthog.com/")).toBe(true);
    expect(body.api_key).toBe(env.POSTHOG_SERVER_KEY);
    expect(body.event).toBe("booth_ended");
    expect(body.distinct_id).toBe(room.boothId);
    const props = body.properties as Record<string, unknown>;
    expect(Object.keys(props).sort()).toEqual(
      [
        "$process_person_profile",
        "awake_s",
        "booth",
        "ended_by",
        "messages",
        "open_min",
        "partner_came",
        "reconnects",
      ].sort(),
    );
    expect(props).toMatchObject({ booth: room.boothId, ended_by: "empty", partner_came: true });
    expect(props.$process_person_profile).toBe(false);
    expect(props.open_min as number).toBeGreaterThanOrEqual(11);
    expect(props.messages as number).toBeGreaterThan(0);
    const text = JSON.stringify(body);
    for (const secret of [
      room.code,
      room.seatKey,
      "Persephone",
      "Theodora",
      hostPerson.ip,
      hostPerson.deviceId,
    ]) {
      expect(text).not.toContain(secret);
    }
  });

  it("partner_came is false when nobody joined the creator", async () => {
    await endedRoom({ guest: false });
    await until(() => posted.length > 0, "a booth_ended");
    expect((posted[0]!.body.properties as Record<string, unknown>).partner_came).toBe(false);
  });

  it("at most one per booth: the ended note's own alarm (a day later) sends nothing", async () => {
    const { room, advance } = await endedRoom({ guest: false });
    await until(() => posted.length > 0, "a booth_ended");
    advance(25 * 60 * MIN);
    await runDurableObjectAlarm(roomStub(room.code));
    await settle();
    expect(posted).toHaveLength(1);
  });

  it("if PostHog can't be reached, the booth still ends normally", async () => {
    postFails = true;
    const { room } = await endedRoom({ guest: false });
    await until(() => posted.length > 0, "a try");
    const res = await createRoom(person()); // the server still works
    expect(res.status).toBe(201);
    const again = await joined(room.code, person(), { name: "x" }).catch(() => null);
    // The ended booth can't be joined (it ended as usual).
    if (again) expect(again.messages.find((m) => m.type === "welcome")).toBeUndefined();
  });

  it("without the server's key (not set up): nothing is sent", async () => {
    const fetcher = vi.fn();
    await sendBoothEnded(undefined, "k3m9x2pq7rtz4wcd", {}, fetcher);
    await sendBoothEnded("", "k3m9x2pq7rtz4wcd", {}, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
