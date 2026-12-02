# Magnolia: design doc

**Status:** living document (written 2026-12-02, capturing decisions made 2026-11-29 onwards). Update it whenever a
decision below changes; record _why_ in the decision log at the bottom.

## 1. Overview

Magnolia is a web platform where long-distance couples do things together, **live**: a virtual photobooth first,
then drawing together, questions, and mini-games. It's inspired by a friend's single-purpose photobooth (LDRbooth),
rebuilt with a better UI, a more marketable stack, and room to grow into many activities.

## 2. Goals and non-goals

**Goals**

- A photobooth that two people in different places can use together in seconds, with no account needed.
- Sharp, identical photo strips for both partners.
- **$0 to run** at small scale, with costs that grow gently and predictably.
- Safe by default: abuse-resistant, privacy-respecting, no surprise bills.
- A codebase that's well tested and easy to extend with new activities.

**Non-goals (for now)**

- Accounts, profiles, saved galleries (after the MVP).
- Group activities beyond 4 people.
- Watch-together/streaming (DRM makes it impractical).
- A native mobile app (web first; App Store later).

## 3. Users

Long-distance couples, ~99% of sessions are exactly 2 people. Often on phones, sometimes on a separate call already
(hence mic-off by default), sometimes using Magnolia _as_ their video call after the activity.

## 4. MVP scope (v1.0)

**The photobooth, end to end, deployed:** create/join with a code or link, live video between both people, a guided
flow (Layout → Shoot → Pick → Frame → Done), download the strip. Plus abuse guardrails, tests, and a live URL.

**Why only the photobooth:** it delivers the core value (doing something fun together, live) on its own; launching
sooner lets real users tell us what to build next ("Coming soon" cards measure interest); and the rooms, video,
realtime server, limits and deploy built for it make every later activity much cheaper.

## 5. Architecture

```
            ┌──────────────────────────── Browser A ───┐        ┌──── Browser B ─────────────────────┐
            │ Next.js website (React, Tailwind)          │        │ same website                        │
            │ camera/mic · canvas (strips) · WebRTC      │◀══════▶│ WebRTC                              │
            └───────────┬───────────────────────────────┘ video,  └───────────────┬────────────────────┘
                        │  WebSocket                        audio,                  │ WebSocket
                        │  (room state, signalling)        photos                   │
                        ▼                                  (peer-to-peer;           ▼
            ┌────────────────────────────────────────┐   TURN relay only if   ┌──────────────┐
            │ Realtime server: Cloudflare Worker      │   a network blocks     │  (same)      │
            │  + one Durable Object per room          │   direct connections)  └──────────────┘
            │  rooms · limits · signalling relay ·    │
            │  countdown referee · TURN credentials   │
            └────────────────────────────────────────┘
   Hosting: website on Vercel · realtime server + TURN on Cloudflare
```

| Part                                  | Responsibility                                                                                                                                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Website** (`apps/web`)              | All UI. Camera, canvas compositing, WebRTC peer connection. Mostly static pages.                                                                                                                                                                             |
| **Realtime server** (`apps/realtime`) | Creates rooms and owns codes; who's in a room (max 2, up to 4 later); relays WebRTC setup messages; referee for shared state (countdown start times, shots, picks); rate limits; issues short-lived TURN credentials. **Never sees video, audio or photos.** |
| **Shared** (`packages/shared`)        | Room codes, Zod message schemas used by both sides, abuse limits in one file.                                                                                                                                                                                |

**Key flows**

1. **Create:** website asks the server to create a room → unique 6-character code (`ABC-DEF`) and link.
2. **Join:** code or link → server checks it exists and isn't full → both browsers connect to the room's Durable Object.
3. **Connect video:** the room relays WebRTC offer/answer/ICE between the two; video then flows directly between them.
4. **Shoot:** the room sets a countdown _start time_ for both; each person captures **their own** full-resolution frame
   and sends it to the partner over a WebRTC data channel, so both strips are sharp and identical.
5. **Strip:** composited in the browser (canvas), stamped with the host's date, downloaded. Nothing is uploaded.

## 6. Rooms

- **Activity-level rooms for now**, structured so moving to **platform-level** rooms later (one room for a date,
  switching activities without reconnecting) is a small change: the room/call/connection layer is separate from activities.
- **Codes** are 6 characters from a 32-character alphabet without `0/O/1/I` (~1 billion combinations), displayed
  `ABC-DEF`. A code is an alias for an internal room; with accounts later, paired couples won't need codes at all,
  but codes stay for guests and trying Magnolia without signing up.
- Booth choices (layout, shot style, picks) are **group decisions**: either partner can change them and both see it live.
- Rooms are **activity-agnostic** on the server: nothing in the room logic is photobooth-specific. A room "type" will
  be added so later activities reuse the same creation, joining and protections.

### Seats, the host, and reconnecting

- **Host = the person who created the room**, proven by a secret **host key** (256-bit, returned only to the
  creator's browser, sent only inside the WebSocket `hello`, never in a URL; the room stores only its hash).
  The host role decides sides/colours on the strip, whose date is stamped, who starts the video connection, and
  who can **Refresh room**. Booth choices are still group decisions.
- **Seats:** one host seat (key holder only) + guest seat(s). Connecting first doesn't make you host, so an
  intruder with a leaked code can't grab the role in the creator's first second.
- **Host drops:** the room stays open; the guest stays guest (no promotion: it would flip sides and hand "Refresh
  room" to whoever is left). The host seat is **reserved**. The host rejoins with their key from any route
  (refresh, same link, history, or typing the code), and replaces any stale old connection.
- **Host on a new device** (e.g. laptop died → phone, no key): they **knock**; the guest sees "Someone is trying to
  rejoin as Alex. Let them in?" Yes → they become host with a **new** key (the old one stops working). No →
  turned away, and further knocks pause for a minute. Unanswered knocks time out after 60 s. One knock at a time.
- **Refresh room** (host only): removes everyone else, kills the old code immediately, and moves the host to a new
  room with a new code and key. It's the fix for a leaked code (kicking alone is pointless: they'd just rejoin;
  locking keeps the leaked code alive). Keeps the original start time (no extending the 8-hour cap); max 5 per room.
- **Hello first:** a connection gets a seat only after its `hello` (name + optional key); silent connections are
  closed after 10 s. The guest seat isn't reserved when a guest drops (anyone with the code may take it); a leaked
  code is handled by the host's Refresh room.

## 7. Hosting and cost

| Service                            | Free allowance (verified 2026-11-29)                                 | When it costs                       |
| ---------------------------------- | -------------------------------------------------------------------- | ----------------------------------- |
| Vercel Hobby (website)             | 100 GB bandwidth, 1M function calls / month; **non-commercial only** | Pro $20/seat/month once monetised   |
| Cloudflare Workers + DOs           | 100k requests/day, 13,000 GB-s/day; fails (no bill) when exceeded    | $5/month minimum + usage            |
| Cloudflare TURN                    | 1,000 GB / month                                                     | $0.05/GB after                      |
| STUN (Cloudflare/Google)           | Free, unlimited                                                      | n/a                                 |
| Later: Supabase, domain, App Store | 500 MB DB; ~$10–15/yr; $99/yr                                        | When accounts / launch / iOS arrive |

Moving the website from Vercel to Cloudflare later is ~a day of work as long as we avoid Vercel-only products.

**Free vs paid Cloudflare plan (a decision for launch time, not now).** We stay on the free plan, with no card on
file. Its only ceiling is 100,000 requests/day; past that, requests fail until 00:00 UTC (the app is down, but
**nothing is billed**). Our own abuse limits are per person/network and don't need to grow with traffic. Total
capacity does. Before any launch push (a post or video that could bring lots of people at once), decide between
staying free and accepting possible downtime on a viral day, or the $5/month Workers Paid plan (no daily cap,
pennies per extra million requests) plus usage alerts.

## 8. Security, abuse and privacy

Detailed threat model: [`SECURITY.md`](../SECURITY.md). Limits live in
[`packages/shared/src/limits.ts`](../packages/shared/src/limits.ts). Principles:

- **Layered abuse limits**, cheapest first: Cloudflare's edge (floods) → format checks → origin allow-list →
  Turnstile on create (proves a human) → **per-device** limits users might see → a generous hidden **per-IP backstop**
  → the free tier's hard cap. Per-IP alone would block shared networks (schools, offices, mobile carriers) and is
  easily bypassed by bots; per-device alone is bypassed by faking device IDs. Together they cover each other.
- **Wrong codes:** 5 per device (the 1st shows "No booth with that code", then "3, 2, 1 attempts left"), then a
  15-minute block that a correct code can't bypass.
- **Per network: allow → challenge → block** (the standard "step-up challenge" pattern, like a login that shows a
  CAPTCHA after failed attempts). Per IP per 10 minutes: up to 50 code checks need nothing extra; from 50 to 200 each
  needs a Turnstile token (real people pass, usually invisibly; scripts can't); past 200 checks are refused. So big
  shared networks (an 80,000-student campus) keep working while bots are stopped, and getting the number "wrong"
  costs real people a quick check, not a lockout. Attempts are reserved **before** the room lookup in one atomic step
  (refunded for real rooms and failed challenges), so simultaneous bursts can't exceed the limits. IPv6 is grouped by /64.
- **Join passes:** a successful check gives that device a one-time pass to open that room's WebSocket within 2
  minutes, so the join isn't counted or challenged twice. Without a pass, a join is treated like a check, so the
  WebSocket can't be used to guess codes around the challenge.
- **Creating rooms:** every create needs Turnstile, so the per-IP backstop (2,000/day) only stops paid CAPTCHA farms.
- **Where limits are enforced:** inside Durable Objects, which process one request at a time, so caps (room size,
  counters) hold under concurrency. Each room is a `Room` object; each hashed device/IP is a `Limiter` object.
- **Every limit was checked against both sides**: normal use (never hit) vs abuse (always hit). See `limits.ts` comments.
- **TURN is the only resource that can bill**, so it gets a monthly cutoff below the free allowance.
- **Privacy:** video/photos never touch our servers; display names are held only during a session; rate limits store
  salted hashes of IPs/device IDs, never raw ones, and delete themselves after expiry.
- Public endpoints, no auth needed (anonymous users); the server **fails closed** without its settings; dev servers
  only listen on `127.0.0.1`.

## 9. Testing

[`docs/TESTING.md`](TESTING.md): unit, component, Workers-runtime integration, e2e in 4 browsers, accessibility,
coverage minimums, and when a change counts as tested enough.

### Deploy checklist (from the 5-question review)

Things that can only be verified or configured on the real Cloudflare setup:

1. **Edge rate-limit rule** so floods of junk requests (pre-flights, unknown paths, health checks) are dropped by
   Cloudflare before reaching our code and don't count against the free request quota.
2. **Turnstile hostnames:** restrict the site key to our domain in the dashboard, and have the server check the
   `hostname` in Turnstile's verification response (stops someone harvesting tokens with our public site key).
3. **Log privacy:** configure Workers observability so logs don't keep visitors' IPs, and move the device ID out
   of the WebSocket URL (e.g. into the `hello`), so platform logs can't undo our hashed-only storage.
4. **Capacity math:** each code check is ~4–6 internal requests (device counter, network counter, room), i.e. roughly
   20,000 checks/day on the free tier. Feeds the free-vs-paid decision.
5. **Trusted client IP:** `CF-Connecting-IP` is only trustworthy when the Worker is reachable solely through
   Cloudflare (the default). Verify no other route exists.
6. Real Turnstile secret key and allowed origins set as secrets; verify a request without them is refused.

### Known small risks (accepted for now)

- **Hogging the waiting slot:** each room allows one connection that hasn't said hello yet (10 s). Someone with the
  code could keep re-occupying it; it only matters if the real host's old connection also still looks alive at the
  same moment. Fix later if seen: limit waiting connections per network per room.
- The guest's seat isn't reserved while they reconnect (host's Refresh room covers leaked codes).

## 10. Later

Accounts and couple pairing (one account is enough; guests via code) · saved gallery · async activities (daily questions)
· shared backgrounds and face filters (on-device person segmentation) · more frame art · Draw Together, Questions,
Mini-games · iOS app (`apps/mobile` in the same monorepo, versioned separately).

**"Hide my location" (later, with guest mode).** A personal toggle that forces your side of the call through the
TURN relay so your partner's browser never sees your IP (rough city / provider). UI: a toggle in the Create/Join
pop-ups (off by default, remembered on the device, worded as "Hide my location from my partner") plus a 🛡 control
in the call bar (reconnects privately in ~1–2 s); if the relay is unavailable it must ask before connecting
normally, never silently expose. Cost: relayed calls use ~1.35–1.8 GB per call-hour. Privacy off ≈ 3,700–7,400
free call-hours/month (only the ~10–20% of calls that need the relay use it); on for everyone ≈ 550–740. Use cases:
couples who met online, guest mode with friends, leaked links, breakups, privacy-conscious users.

## 11. Decision log

| #   | Decision                                                                         | Alternatives considered                           | Why                                                                                                                                      |
| --- | -------------------------------------------------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Next.js + TypeScript + Tailwind                                                  | Keep FastAPI + vanilla TS (LDRbooth)              | More marketable; better UI tooling                                                                                                       |
| 2   | Peer-to-peer WebRTC                                                              | LiveKit (managed SFU)                             | 1:1 calls don't need a media server; LiveKit's free tier is capped, ~$50/month+ after                                                    |
| 3   | Realtime server on Cloudflare Workers + DOs                                      | Node + WebSocket on Render/Fly; Supabase Realtime | Free tier never sleeps (Render: ~1 min cold start); scales per room; state lives in the room                                             |
| 4   | Next.js backend only for HTTP work later                                         | Do everything in Next.js                          | Serverless functions can't hold WebSockets; realtime needs a long-lived server                                                           |
| 5   | Cloudflare TURN                                                                  | Metered, Twilio, Xirsys, self-hosted coturn       | 1 TB/month free, then cheapest per GB; coturn on Hetzner (~€6/mo) as the fallback                                                        |
| 6   | Vercel for the website                                                           | Cloudflare (OpenNext)                             | Best Next.js experience, free; moving later is cheap                                                                                     |
| 7   | Activity-level rooms, built to go platform-level                                 | Platform-level now                                | Simpler now; switching later is small by design                                                                                          |
| 8   | MVP = photobooth only                                                            | All activities first                              | Launch sooner, learn from users, later activities reuse the infrastructure                                                               |
| 9   | Each person captures their own frame and sends it                                | Capture the partner's incoming video (LDRbooth)   | Partner frames from compressed video can be blurry and differ between strips                                                             |
| 10  | Mic off by default, with a mute toggle                                           | Mic on                                            | Many couples are already on a separate call                                                                                              |
| 11  | Host's date on the strip                                                         | Each viewer's local date                          | Across timezones the two strips could show different dates                                                                               |
| 12  | Layered limits (Turnstile + device + IP backstop)                                | Per-IP only                                       | Per-IP blocks shared networks and is easily bypassed by bots                                                                             |
| 13  | Small PRs per piece of a feature                                                 | One PR per feature                                | Reviewable, easy to find/undo problems, focused security review                                                                          |
| 14  | 0.x versions until the MVP; version = finished feature                           | A version per PR                                  | Websites deploy on merge; versions are milestones. Proper release automation matters for the mobile app                                  |
| 15  | Device-level limits + per-IP backstop (IPv6 by /64)                              | Per-IP only; per-device only                      | Shared networks vs fake devices: each layer covers the other's weakness                                                                  |
| 16  | 5 wrong codes, countdown from the 2nd, 15-min block                              | 10 per 10 min; no countdown                       | Users get warned before they're blocked; 5 is plenty for typos                                                                           |
| 17  | Count IP guesses before the room lookup (atomic), refund real rooms              | Count only after a miss                           | Security review showed bursts slipped past (120/120 answered); now capped at exactly 50                                                  |
| 18  | Max session stays 8 hours                                                        | 24 hours (for couples who sleep on call)          | Owner's call for now; quiet rooms cost nothing, so raising it later is a one-line change. Revisit with video/TURN costs                  |
| 19  | Server fails closed without origins / salt / Turnstile secret                    | Fall back to permissive defaults                  | A missing secret in production should break loudly, not run unprotected                                                                  |
| 20  | Per-IP code checks: allow 50 → challenge to 200 → block                          | Hard block at 50; much higher hard limits         | Fixed per-IP numbers can't fit both one home and a campus. Challenging instead of blocking makes "wrong" numbers harmless to real people |
| 21  | Create-room IP backstop 2,000/day                                                | 100/day                                           | Every create already needs Turnstile; 100 would block big shared networks                                                                |
| 22  | Stay on the free Cloudflare plan; revisit before launch                          | Paid plan now                                     | Worst case on free is downtime, never a bill. Decide on $5/month when promoting                                                          |
| 23  | Host = creator, proven by a secret host key; seats instead of "first to connect" | First to connect is host                          | An intruder could become host in the creator's first second, or steal the seat during a reconnect                                        |
| 24  | "Refresh room": remove others + new code (host only)                             | Kick only; kick + lock                            | Kicking is pointless with a leaked code; locking keeps the leaked code alive and blocks the real partner                                 |
| 25  | Host on a new device knocks; the guest approves                                  | Create a new room; seat opens after a timeout     | One tap each, and the partner is the human check. A timeout would let an intruder just wait                                              |
| 26  | Guest is never promoted when the host drops                                      | Temporary host                                    | Would flip sides/colours and hand Refresh room to whoever is left (possibly the intruder)                                                |
| 27  | Only failed bot checks count toward the per-network cap, after they fail         | Reserve every check first                         | Reserving first throttled real people creating rooms at the same moment on busy networks (found by a test)                               |
| 28  | Hide-my-location toggle: later (with guest mode)                                 | Now; always on                                    | Couples mostly trust each other; relaying everything would cut free call-hours ~5-10×                                                    |
