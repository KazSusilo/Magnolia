# 38: Call quality that adapts (and the relay, designed for later)

**Status:** Implemented in #38 · **PR:** #38 · **Tag:** `progress/38-call-quality`

## Goal

Direct calls cost nothing, so they should look as good as the connection allows: up to 1080p, stepping back to 720p
when the upload can't keep up, with a short label saying so. The relay (TURN) for strict networks was designed in
full here but is **not built yet**: Cloudflare needs a card on file for it, and it has no spending limit or usage
email for it. The user decides later (design kept in "Later: the relay" below).

**Words used here:** speeds are in megabits a second (Mbit/s); sizes in megabytes (MB): 8 bits = 1 byte.

## Sketches

The label, top left of your partner's video, for 3 s when their picture changes size (option A, chosen from the
mockups in [`38-call-quality/`](38-call-quality/), branch `exp/quality-label`):

```
 ┌──────────────────────────┐      ┌──────────────────────────┐
 │ (1080p)        (3:42 pm) │      │ (720p)         (3:42 pm) │   dark glass pills, like the local time
 │                          │      │                          │
 │        (partner)         │      │        (partner)         │
 │ (● Sienna)               │      │ (● Sienna)               │
 └──────────────────────────┘      └──────────────────────────┘
   stepped up                         stepped down
```

When a call can't connect (no relay yet), the message gets a tip:

```
 ┌────────────────────────────────────────────┐
 │  Couldn't connect video. Some networks     │
 │  (like offices or schools) block it. Try   │
 │  again, or try another network (like home  │
 │  Wi-Fi or phone data).        [Try again]  │
 └────────────────────────────────────────────┘
```

## Promises

**Call quality (direct calls)**

- **P1. Start at 720p, capped at 2.5 Mbit/s** (up from 1.5 today; the browser's own default).
- **P2. Step up to 1080p (capped at 4 Mbit/s)** after the browser says it can send **over 4.5 Mbit/s** for **5 s**
  in a row, not before **6 s** into a new or reconnected call (so 6 s at the earliest).
  - Boundary: 4.9 s over 4.5 Mbit/s: no step; 5 s: steps (once past 6 s). Exactly 4.5 Mbit/s: not "over".
  - The camera must really give 1080p (checked again 1 s after the switch: some browsers report it late). If it
    doesn't (busy in another window, or a camera that can't), the call stays at 720p and tries again after the
    10 s wait (P3); after **3** refusals with that camera it stops trying until the camera is turned on again.
- **P3. Step down to 720p** after **3 s** in a row **under 4 Mbit/s**; after a step down, no step up for **10 s**.
  - Boundary: 2.9 s under: stays; 3 s: steps down. 9.9 s after a step down: no step up even if fast.
- **P4. Camera back on** starts again at 720p with the same rules.
- **P5. Phones stay at 720p** (2.5 Mbit/s).
- **P6. The label:** "1080p" or "720p" in a dark glass pill (like the local time) at the top left of your
  partner's video for **3 s** when their picture steps up or down, then gone. Not on the first picture of a call,
  and not while the connection note (#36) is showing there (the note already explains it). The connection bars
  (#36) are unchanged: 720p and 1080p both count as good.
- **P7. Photos are unchanged:** always at the camera's best (1080p), whatever the call sends.
- **P8. One set of numbers:** the two duplicate call caps in `limits.ts` (1.5 and 2 Mbit/s) become the 720p and
  1080p caps above.
- **P9. "Couldn't connect video"** says: "Couldn't connect video. Some networks (offices, schools, etc.) block it. Please try on another network." with the **Try again** button under it (the
  user's wording, 2026-12-11).

- **P12. Sharp from the start.** For the first **10 s** of a call (new, reconnected, or your camera back on) and
  for 10 s after each step up to 1080p, the browser keeps the picture at full size and squeezes it harder instead of
  shrinking it (`degradationPreference: "maintain-resolution"`); after that, the browser's usual way
  (`"maintain-framerate"`: smooth first, smaller if it must). Measured in Chrome: 720p from the first half second
  instead of after ~12.5 s (180p, 270p, 360p, 540p, then 720p). The same amount of data either way; a weak
  connection looks blocky or choppy for those 10 s instead of tiny. The connection bars are unchanged (the user).
  - Boundary: 9.9 s into the call: still full size; 10 s: back to the usual way.

**Docs**

- **P11. "Photos aren't affected" only on Shoot** (changes #36 P11, which said it on every photobooth step):
  photos are only taken on Shoot, so elsewhere the note is just "Sienna's connection is weak / okay". On Shoot:
  "…, photos aren't affected" (red or yellow), and it still opens by itself there.
- **P10. `docs/FILMING.md`:** the story from the first idea to now, chapter by chapter, for filming (public: no
  private paths or personal details).

## Not in scope

- **The relay (TURN):** designed below, built later (needs the user's card decision).
- "Hide my location" (DESIGN §10): later, needs the relay.

## Decisions

| Question                                | Answer (and who decided)                                                                                                                                                                                                                                           |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Build the relay now?                    | No: Cloudflare needs a card for it and offers no spending limit or usage email for it (usage emails need a paid plan and don't list the relay). Skipped for now; the design is kept below. User, 2026-12-11.                                                       |
| Direct quality                          | 720p 2.5 Mbit/s, 1080p 4 Mbit/s; up over 4.5 for 5 s (not before 6 s; was 5, changed after measuring Chrome), down under 4 for 3 s, 10 s before stepping up again. User, 2026-12-11 (changes the 4/3 Mbit/s and 10 s agreed on 2026-12-10).                        |
| Step-up 4.5 or 5? Caps on direct calls? | 4.5 with 2.5 Mbit/s at 720p and 4 at 1080p (option a). Direct calls cost us nothing, but the caps keep each couple's upload sensible; browsers' own default is 2.5 for any picture 720p and up, so without ours 1080p would look barely sharper. User, 2026-12-11. |
| Label                                   | "1080p" and "720p", 3 s each (not "HD": 720p is HD too); option A, the dark glass pill, no arrows; skipped while the connection note shows. User, 2026-12-11.                                                                                                      |
| "Couldn't connect" wording              | As in P9. User, 2026-12-11.                                                                                                                                                                                                                                        |

## Cost and abuse (the 5 questions)

- **Cost:** none. Video goes directly between the two browsers (free); nothing new reaches our server. The caps
  live in the browser and only matter for honest smoothness, since direct video costs us nothing at any speed.
- **Finding things:** nothing new to find.
- **Bothering the partner:** a modified browser could send its partner a heavier picture than 4 Mbit/s; the
  partner's browser just receives what its connection allows (as with any video call). The label only shows the
  size actually received.
- **Growth:** no server cost, so none.
- **Many at once:** steps are decided by each browser for its own upload; the two never fight.

## Test plan

| Promise     | Tests                                                                                                                                                                                                                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1–P5       | web `quality.test.ts` (every boundary: 5 s, 6 s, 3 s, 10 s, exactly 4.5 and 4 Mbit/s; phones), `call.test.ts` "#38" (camera switch, Shoot, camera off/on, refusals, late size, call end, reconnect, hung reading), `peer38.test.ts` (caps, the reading); e2e `quality38.spec.ts` (a real call steps up) |
| P6          | web `quality.test.ts` (from 720p, 2 readings, 3 s, 10 s gap), `quality38.test.tsx` (on the tile, hidden with the Shoot note, pill classes); e2e `quality38.spec.ts` (a real "1080p", computed colours, top left, gone after)                                                                            |
| P7          | `call.test.ts` (Shoot keeps the 1080p camera on a step down); e2e `style.spec.ts` #27 (changed by #38: Alex on a phone)                                                                                                                                                                                 |
| P8          | shared `limits.test.ts`; web `peer.test.ts`, `peer38.test.ts`                                                                                                                                                                                                                                           |
| P9          | web `quality38.test.tsx`                                                                                                                                                                                                                                                                                |
| P10         | web `filming38.test.ts` (chapters, no private paths)                                                                                                                                                                                                                                                    |
| P11         | web `signal.test.ts` (every step), `polishR5.test.tsx` (the notes off Shoot, changed by #38)                                                                                                                                                                                                            |
| P12         | web `peer38.test.ts` (the setting on the video, kept across size changes), `call.test.ts` (10 s at the start, after a step up, camera back on, a reconnect; cleared when the call ends); e2e `quality38.spec.ts` (a real call's first pictures are 720p)                                                |
| Testing aid | web `quality.test.ts` (the development switch: used in development, ignored in production, junk ignored)                                                                                                                                                                                                |

## Later: the relay (designed 2026-12-11, not built)

Some networks block direct video; a relay (TURN: a Cloudflare server that forwards the video) fixes that, and is
the only part of Magnolia that can cost money. A **pass** is the relay's login (a username and password our
server gets from Cloudflare for one person); a pass that sends nothing costs nothing. Agreed with the user:

**Who gets a pass**

- **R1. Passes come with the call.** When both of you are in the room with your cameras on, each browser gets a
  pass from our server and gives it to the browser with the direct options. The browser always prefers a direct
  path; the relay is used only when none works (no extra wait).
  - Attack: a stranger without a seat, someone alone in the room, a closed room: refused, nothing asked of Cloudflare.
  - Alone in the lobby: nothing is blocked (your own picture never uses the network).
- **R2. Unused passes are handed back.** A call that is connected directly 1 minute after it started returns its
  pass (cancelled at Cloudflare). If it later needs one (the direct path breaks), it asks again.
- **R3. Passes are short-lived.** Each works for at most **2 hours** (the browser gets a new one before then if
  the call is still on) and is **cancelled** when that person leaves or drops, someone else takes their seat, or
  the room ends. Coming back gets a new pass; the call reconnects in a few seconds as today.
- **R4. Per person:** at most **5 passes per seat per hour** (reconnects, reloads, refreshes) and **20 per device
  per day**.
  - Boundary: the 5th in an hour works, the 6th is refused (the call keeps trying direct); it works again an hour
    after the 1st.

**Watching what passes do (all on our server)**

- **R5. The speed rule.** Every minute while any pass is active, the server reads Cloudflare's per-pass figures. A
  pass that carried **more than 60 MB in a minute** is cancelled (our own call sends at most ~24 MB a minute through
  the relay: 1.5 Mbit/s of video plus sound, both directions), and its network gets **no passes for 24 hours**
  (calls there still try direct).
  - Boundary: 60 MB in a minute: kept; just over: cancelled.
- **R6. Per network: at most 12 GB of relay a day** (one full 8-hour relayed session is ~11.5 GB); then no new
  passes for that network until the day resets (00:00 UTC), and its active ones are cancelled.
- **R7. At most 50 passes using the relay at once**, in the whole app (~25 relayed calls, ~125–250 calls in all).
  Past it, new calls get no pass and try direct.
- **R8. The monthly stop: 875 GB.** Once Cloudflare's figures for this month reach 875 GB, no new passes, and the
  active ones are cancelled, until the 1st (UTC). Fails closed: if the figures can't be read, no new passes.
  - Why 875: the worst burst before the speed rule catches it is ~2 GB per pass (~100 Mbit/s for ~2.5 min: the
    figures arrive ~30 s late in 1-minute steps, checked every minute) × 50 passes = 100 GB, plus a 25 GB buffer.
    That figure is measured on our own pass before deploy (the spec is updated if it's higher).
  - Worst case is never a bill: the relay switches off until the 1st; calls that can go direct carry on.
- **R9. No settings, no relay.** Without the relay settings on the server (tests, anyone running the code), calls
  work exactly as today, direct only. The settings are secrets, never in the code or chat.

Relayed calls: always 720p at 1.5 Mbit/s.

- **Cost:** a pass is free; data through the relay bills past 1,000 GB a month ($0.05/GB). An honest relayed call
  is ~1.44 GB an hour (1.6 Mbit/s each way ÷ 8 = 0.2 MB/s × 3,600 s × 2 directions). Our speed cap lives in the
  browser, so a modified browser (edited site code or a script) can ignore it and push ~100 Mbit/s (~45 GB an
  hour) through a pass. What stops that is all server-side: passes only for full rooms (each room needs a bot
  check), 5 per seat per hour, 50 relayed at once, the 60 MB/minute rule (caught within ~2.5 min, ~2 GB), 24 h
  off for that network, 12 GB per network per day, and the 875 GB stop. Our server's own cost: one request to
  Cloudflare's figures a minute, only while passes are active, and one to Cloudflare per pass handed out or
  cancelled (free).
- **Safety extras (asked for by the user, 2026-12-11):** Cloudflare has no spending limit and no usage email for
  the relay, so: (1) at the stop, the server **deletes the relay key** through Cloudflare's API (every pass dies in
  seconds; nothing works until a new key is made by hand; check that the API offers this); (2) a **separate
  watchdog** (a free scheduled Worker) reads the usage every few minutes, deletes the key itself past 900 GB, and
  warns the user at 250, 500 and 750 GB (e.g. by opening a GitHub issue, which GitHub emails); (3) the **card's own
  limit** (a bank spending limit, virtual card number or per-charge alert). Left over: a burst of up to ~100 GB in
  the minute or two before the cut (hence 875), and a declined charge would still be owed.
- **Before it's live:** the hardening PR's photo re-send cap (it could become relay traffic), and measuring a
  pass's real top speed (the 875 GB stop assumes ~100 Mbit/s).

## Changes

- 2026-12-11 (before approval): the relay designed with the user (passes at the start of the call, the speed rule,
  per-network daily limit, 50 at once, the 875 GB stop with its math); direct caps raised; step-up settle 6 s; 10 s
  before stepping up again; the 1080p/720p label (option A, hidden while the note shows); then the relay moved to
  "Later" (Cloudflare needs a card, with no spending limit or usage email); the "Couldn't connect" tip added
  (phone data not the only suggestion: it can be strict too). Agreed by the user.
- 2026-12-11, from the real-browser test: a picture arrives tiny (180p) and sharpens over ~10 s, so the first size
  seen can already be 1080p and the label never showed. Every call starts at 720p, so the label now counts from
  720p: reaching 1080p is a step up ("1080p"); reaching 720p says nothing. Measured too: Chrome reports at most
  ~2.2× the cap it's sending at (about 5.1–5.6 Mbit/s at the 2.5 Mbit/s 720p cap), so a 5 Mbit/s step-up sat on
  that ceiling: one real call stepped up, the next never did. The step-up is now **over 4.5 Mbit/s** (still above
  1080p's 4 Mbit/s cap; the step down stays under 4, with the 10 s wait).
  Added a development-only "pretend my upload is N Mbit/s" switch for trying the step down by hand (the real site
  ignores it, tested). Also found: the test camera sometimes refused the switch to 1080p (two people sharing one
  camera device), and one refusal turned 1080p off for the whole call; now it retries after 10 s, up to 3 times,
  and re-checks the camera 1 s after a switch (P2).
- 2026-12-11, independent review: when a call ended at 1080p the camera stayed at 1080p (alone in the lobby, and
  even off the Shoot step afterwards): a call that ends now goes back to 720p. Turning your camera off and on now
  also clears the 3-refusal limit (P2's "turned on again"). The label waits until a new size has held for 2
  readings (~1 s), at most one label every 10 s, so Chrome's own brief dips (1080p to ~810p for a moment) or a
  partner's browser flipping sizes can't keep it flashing. A speed reading that hangs is given up after 2 s.
- 2026-12-11, found while previewing every state for the user: the Shoot note (#36 P11) never opened by itself on
  the development server when the tile appeared with the bars already up (arriving on Shoot): React's strict mode
  starts each effect, stops it and starts it again, and the first start counted as "shown". Fixed (a stop within
  50 ms doesn't count); the real site was never affected. Test: `quality38.test.tsx` (strict mode).
- 2026-12-11, from the user: "photos aren't affected" showed on Pick (and every photobooth step after the lobby,
  as #36 P11 said); photos are only taken on Shoot, so it's Shoot only now (P11).
- 2026-12-11: P9 in the user's words: "Couldn't connect video. Some networks (offices, schools, etc.) block it. Please try on another network." (Try again stays).
- 2026-12-11: the user confirmed 4.5 and the caps (option a). Screenshots of every state as built (from the real
  components, a preview page on `exp/quality-label`): `38-call-quality/as-built-light.png`, `as-built-dark.png`.
- 2026-12-11, from the user trying it: "a button cannot be inside a button" (Next.js warning). Your own bars (#36)
  were inside your tag, a button in the lobby; they sit beside it now, in their own small pill. Every unit test now
  fails on invalid HTML nesting (`vitest.setup.ts`). Test: `quality38.test.tsx`.
- 2026-12-11, from the user trying it ("it takes a while for the quality to look good"): Chrome starts every call
  at 180p and enlarges it over ~12 s. Measured three fixes; "keep the size" gave 720p in 0.5 s ("balanced" was
  worse; a higher start speed changed nothing). Used for 10 s at the start and after each step up (the user chose
  10 s over 5: going back while the speed estimate is still climbing could shrink the picture again) (P12).
