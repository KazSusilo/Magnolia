import { DurableObject } from "cloudflare:workers";
import {
  blockedFor,
  consume,
  gate,
  recordWrongCode,
  refund,
  type GateRule,
  type GuessPolicy,
  type GuessResult,
  type GuessState,
  type RatedWindow,
  type Window,
} from "./windows";

export type GateResult =
  | { ok: true }
  | { refused: "blocked"; key: string; retryAfterMs: number }
  | { refused: "window" | "minute" | "day"; retryAfterMs: number }
  | { needsBotCheck: true; blockedBy?: string; retryAfterMs?: number; day?: true };

/**
 * Rate-limit counters for ONE identity (a hashed device ID or a hashed IP address). One instance per
 * identity, named "<kind>:<hash>"; raw IPs and device IDs are never stored. Counters clean themselves up.
 */
export class Limiter extends DurableObject<Env> {
  /** Records one event in the named window; refuses once `limit` is reached. */
  async consume(name: string, limit: number, windowMs: number) {
    const now = Date.now();
    const result = consume(await this.ctx.storage.get<Window>(name), now, limit, windowMs);
    if (result.allowed) {
      await this.ctx.storage.put(name, result.next);
      await this.scheduleCleanup(result.next.resetAt);
    }
    return {
      allowed: result.allowed,
      remaining: result.remaining,
      retryAfterMs: result.retryAfterMs,
    };
  }

  /** True if the named window is already full, without recording anything. */
  async isFull(name: string, limit: number): Promise<boolean> {
    const w = await this.ctx.storage.get<Window>(name);
    return !!w && Date.now() < w.resetAt && w.count >= limit;
  }

  /** Gives back one event recorded by `consume` (e.g. a reserved guess that was a correct code). */
  async refund(name: string): Promise<void> {
    const next = refund(await this.ctx.storage.get<Window>(name), Date.now());
    if (next) await this.ctx.storage.put(name, next);
  }

  /** After a successful code check: lets this device open that room's WebSocket once, shortly after. */
  async grantJoinPass(code: string, ttlMs: number): Promise<void> {
    const pass: Window = { count: 1, resetAt: Date.now() + ttlMs };
    await this.ctx.storage.put(`pass:${code}`, pass);
    await this.scheduleCleanup(pass.resetAt);
  }

  /** Uses up a join pass. True if there was a valid one. */
  async useJoinPass(code: string): Promise<boolean> {
    const key = `pass:${code}`;
    const pass = await this.ctx.storage.get<Window>(key);
    if (!pass) return false;
    await this.ctx.storage.delete(key);
    return pass.resetAt > Date.now();
  }

  /**
   * Once a device has been seated in a room: it may reconnect to that room (without a code check) until the
   * room's 8 hours are up. Reconnects after Wi-Fi blips then never hit network-wide limits or challenges.
   */
  async grantRejoinPass(code: string, until: number): Promise<void> {
    const key = `rejoin:${code}`;
    const existing = await this.ctx.storage.get<Window>(key);
    if (existing && existing.resetAt >= until) return; // already has it: no extra writes per reconnect
    await this.ctx.storage.put(key, { count: 1, resetAt: until } satisfies Window);
    await this.scheduleCleanup(until);
  }

  /**
   * True if this device has a rejoin pass for the room. Reads only (#48 P4: how often it's used is counted in
   * Cloudflare's memory, so a reconnect writes nothing).
   */
  async hasRejoinPass(code: string): Promise<boolean> {
    const pass = await this.ctx.storage.get<Window>(`rejoin:${code}`);
    return !!pass && pass.resetAt > Date.now();
  }

  /** #48 P4: someone else took this device's seat over: its rejoin pass for that room ends. */
  async revokeRejoinPass(code: string): Promise<void> {
    if (await this.ctx.storage.get(`rejoin:${code}`))
      await this.ctx.storage.delete(`rejoin:${code}`);
  }

  /**
   * #48 P1: stops the key for `ms` (a network over its failed bot checks). One write; none if it's already stopped
   * for at least as long.
   */
  async block(key: string, ms: number): Promise<void> {
    const until = Date.now() + ms;
    const current = await this.ctx.storage.get<GuessState>(key);
    if ((current?.blockedUntil ?? 0) >= until - 1000) return;
    await this.ctx.storage.put<GuessState>(key, { ...current, blockedUntil: until });
    await this.scheduleCleanup(until);
  }

  /**
   * Checks a counter (#40): its blocks, its window, its minute, whether it needs a bot check, all in one call. With
   * `count`, an ok answer is recorded (one write); every refusal, and a `count: false` look, writes nothing.
   */
  async gate(rule: GateRule, botChecked: boolean, count = true): Promise<GateResult> {
    const now = Date.now();
    const blocks: Record<string, GuessState | undefined> = {};
    for (const key of [...(rule.blocks ?? []), ...(rule.challengeBlocks ?? [])]) {
      blocks[key] = await this.ctx.storage.get<GuessState>(key);
    }
    const answer = gate(
      await this.ctx.storage.get<RatedWindow>(rule.name),
      blocks,
      now,
      rule,
      botChecked,
    );
    if (!("ok" in answer)) return answer;
    if (count) {
      await this.ctx.storage.put(rule.name, answer.next);
      await this.scheduleCleanup(answer.next.resetAt);
    }
    return { ok: true };
  }

  /** Milliseconds this identity is still blocked by a failure counter (0 = not blocked). */
  async codeBlockedFor(key = "wrong-codes"): Promise<number> {
    return blockedFor(await this.ctx.storage.get<GuessState>(key), Date.now());
  }

  /** Records a failure (a wrong code, a failed bot check): at the policy's limit, the key is blocked. */
  async recordWrongCode(policy: GuessPolicy, key = "wrong-codes"): Promise<GuessResult> {
    const now = Date.now();
    const result = recordWrongCode(await this.ctx.storage.get<GuessState>(key), now, policy);
    await this.ctx.storage.put(key, result.next);
    await this.scheduleCleanup(
      Math.max(result.next.blockedUntil ?? 0, result.next.failures?.resetAt ?? 0),
    );
    return result;
  }

  /** Deletes everything once every counter has expired. */
  override async alarm(): Promise<void> {
    const now = Date.now();
    const entries = await this.ctx.storage.list<Window | GuessState>();
    let latest = 0;
    for (const value of entries.values()) {
      latest = Math.max(latest, expiry(value));
    }
    if (latest <= now) await this.ctx.storage.deleteAll();
    else await this.ctx.storage.setAlarm(latest);
  }

  /**
   * Makes sure a cleanup alarm is set. Only when there's none (each set is a storage write: review, every new
   * counter used to move it): when it goes off, `alarm()` moves it to the latest expiry.
   */
  private async scheduleCleanup(at: number) {
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(at);
  }
}

function expiry(value: Window | GuessState): number {
  if ("resetAt" in value) {
    const r = value as RatedWindow;
    return Math.max(r.resetAt, r.minute?.resetAt ?? 0, r.day?.resetAt ?? 0);
  }
  return Math.max(value.blockedUntil ?? 0, value.failures?.resetAt ?? 0);
}
