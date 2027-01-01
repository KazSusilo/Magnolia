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

### The video call

- **One button: Turn on camera, and only the camera is asked for.** The booth is about video, so there's no
  "join a call" and no mic prompt (couples often talk on WhatsApp or FaceTime anyway; Digibooth works the same
  way). The sound code is kept: if you've **already allowed the mic for this site** in your browser's settings,
  it's used too, starting **muted**, with a mute button and the speaking glow. Otherwise: no mic button and no
  muted icon for you on either screen (your announcement says you have no mic). No camera, or the camera
  blocked: you're told why ("…or open this booth on your phone"), with Try again; without video there's no
  photobooth, so someone without a camera can't watch either, for now.
- **Consent first.** Nothing call-related happens until you press **Turn on camera**: no camera, no video
  connection, and no messages, so your network addresses (roughly your location) are never shared without your
  click, not even with a stranger holding a leaked code. You see your partner once you've turned yours on too
  ("Turn on your camera to see Sam"). If a **different person** takes your partner's seat
  (a new device, or a stranger with the code), you leave the call automatically and must click again. When the
  booth ends (session over, opened elsewhere, seat taken) or you leave, the camera turns off.
- **Direct between the two browsers** (WebRTC), found with Cloudflare's free STUN server only (each one you use
  sees your IP). The room only passes the small setup messages between the two seated people; the video never
  touches our servers. Once camera permission is granted, browsers also share local network addresses with the
  partner (accepted, disclosed in SECURITY.md). A relay (TURN) for strict networks comes in the next PR.
- **The host always starts the setup and the guest only answers**, so the two browsers can never start at the same
  instant ("glare", which Chrome recovers from badly: found by repeated tests). Each joining of the call gets a
  session id; setup messages from older sessions are ignored, and a connection is rebuilt only when a session
  changes (joining, reconnecting, Try again), at most 5 times a minute per partner, so two browsers can't restart
  each other in a loop. Early network-path messages are held (up to 50) until they can be used.
- **Cost** (the free tier counts requests, server time and storage writes separately): setup is ~20–60 messages
  per connection and never touches storage. Each seat may send 1,000 messages an hour (kept with each connection,
  so it survives the room being unloaded from memory, and saved when a seat is left, so reconnecting doesn't reset
  it: one storage write per departure, none when nothing changed); over it, that connection is closed and the
  website shows "Too much activity" instead of reconnecting (which would loop). The room itself may be kept awake
  at most 20 minutes an hour and 60 a day (#40, see §8). That caps one booth at ~100 requests and 20 minutes of
  server time (~150 GB-s) an hour. Before hello, anything but hello closes the connection. Video restarts: 3 per
  connection, then "Try again". Video quality capped at 2.5 Mbit/s at 720p, 4 Mbit/s at 1080p (#38; was 1.5).
- **The host's setup always has a sound slot and a video slot**, and the guest answers "send and receive" on both,
  so either track can be swapped in later without a new setup (which only the host could start).
- **The speaking glow** (like Discord's ring): a tile glows in that **person's own colour** (for now the host
  pink, the guest blue; whatever they pick once people can choose a colour) while sound is actually coming through, your
  own (so you know your mic works and you're unmuted) and your partner's (so you know their sound reaches you),
  even with cameras off. Measured on your device from the audio itself (nothing is sent), ten times a second,
  each check looking at all the sound since the last one (so a quick "hi" isn't missed),
  with a short hold so it doesn't flicker between words. The sound meter starts with your Join click (browsers
  only allow it then) and is shut down when you leave.
- **Like a real photobooth: host on the left, guest on the right, everyone mirrored, on both screens.** Both
  screens show exactly the same picture, so the photo strip is exactly what each of you saw (the rule: what you
  see is what the photo will be). Posing feels like a mirror, and a heart made of two halves meets in the
  middle. The cost: writing (a shirt, a sign) reads backwards, as in the Mac's Photo Booth. **Swap sides** lets a
  couple switch places like in a real booth (see "The Layout step").
- **The website paces itself** to 80% of the room's flood limit (bursts of 40, then 16 a second, per
  connection); extra messages wait their turn, in order. An honest browser must never trip the limit, however many
  network addresses a machine has (Firefox sends twice Chrome's; found when the host was kicked with "Too much
  activity" after a partner came back). Sound and video share one network path ("max-bundle"), halving the setup
  messages.
- **Recovery:** reconnects with the room (PR #12) rebuild the call automatically; camera problems (blocked,
  missing, busy, not https) each get a message and Try again.

### The booth screen and the Layout step

- **Alone:** your camera in the middle and the big code and link, to invite your partner. Nothing else yet.
- **Both here:** a top row with Leave booth on the left and a small code chip on the right; under it the steps bar
  (Layout → Shoot → Pick → Frame → Done), centred above both columns; then the videos (with Mute and Camera) on the
  left and a **steps panel** with the current step's choices on the right. On a laptop/PC (1280px wide or more)
  the panel lines up with the videos, top and bottom, so the layouts are compact (two columns, strips then cards);
  on a phone, tablet or narrower window it stacks under the videos. One page, no reloads.
- **Five layouts**, each photo being both of you side by side, in two print sizes like a real photobooth: a
  **strip** is 2×6 in (printed as two identical strips side by side on a 4×6 sheet): **4-cut** (the default) and
  **3-cut** (bigger photos); a **card** is a full 4×6 in, with bigger photos still: **2-cut**, **Grid** (2×2) and
  **Polaroid** (one large photo, thick bottom border).
- **Group decisions with the room as referee:** either person can choose a layout or press Swap sides; the click
  asks the room, and the room's answer is what both screens show, so they can't disagree. A line says who changed
  what ("Sam chose the Grid") to screen readers only (it's obvious on screen). **Swap sides** is on the Shoot
  step, in the panel. The layouts work like a standard radio group with the keyboard. Choosing what's
  already chosen changes nothing.
- **Who's here:** your partner's empty tile says **"Waiting…"** on its name tag, then their name when they
  join ("Sam is here!" is read to screen readers only).
- **Ready, together:** you each press **Ready** ("Waiting for Sam…" / "Sam is ready", on a line under the button, which never moves); when both of you have,
  you both move to the next step. Changing the layout clears both Readys (you agree on the final choice);
  swapping sides doesn't. Someone leaving clears them too, and a partner whose connection has gone silent doesn't
  count as here. Either of you can go **Back**. Ready has no half-second gap, so two Readys at the same instant
  both count, and each Ready names the layout you saw, so it can't land on one your partner just switched to.
- **Kept, for free:** every seated connection holds the same copy (newest wins, by a version number), with no
  storage write per change; the last person out saves it inside the existing "booth is empty" write; your own
  connection being replaced keeps it.
- **No fighting, no flickering:** a layout, sides or step change closer than half a second to the last change **of
  the same kind** is ignored (so a layout right after Back counts), and every message counts against the usual
  per-person budgets. Cost: 1/20 of a request each, no storage writes.
- **(Since #17)** The steps are Layout → Shoot → Pick → **Style** → Done. Four layouts, as tiles with a traditional
  drawing, a name and a line: **4 cut** "Classic", **Grid** "2×2", **2 cut** "Two shots", **Polaroid** "Instant
  photo". Every photo is 16:9 (two people side by side, half each); the prints are shaped to fit (strip 2×5 in,
  Grid 6×4, 2-cut 4×5, Polaroid 4×3). The button is **Select / Deselect**; Swap sides sits under the cameras.
  Leave booth asks first. Your camera and mic are icons at the bottom right of your tile.

### The Shoot step (#17)

- **Get ready:** the cameras in the photo's shape (halves joined in the middle), Swap sides and the numbered photo
  slots under them, in one row; on the right a short panel with Back, the timer (3 → 5 → 10 s), **1 by 1** (the
  default; off is automatic) and **Ready**. Both Ready: the shoot.
- **The shoot:** the cameras centred, the countdown over them ("Next photo in 7", then 3, 2, 1, a flash), Swap
  sides and one button that never disappears (Take photo / Continue, Stop while counting), the photos filling up;
  click one to see it big. After the last photo, straight to Pick.
- **The room referees, cheaply:** a run is a start time (the room's clock; each browser converts its own) and a
  count, with no timers: which photos count is worked out from the time when anyone asks. A stop counts a photo
  only if it came at least 1 s after it (so both screens agree); Swap sides is refused in the last second before a
  photo; each photo keeps the sides it was taken with. A dropout, your camera going off, or the video connection
  failing stops it (photos kept); coming back mid-shoot stops it too.
- **Sharper photos, the same call (#27):** the camera is asked for 1080p (1920 × 1080, 30 frames a second) only on
  the Shoot step, from leaving Layout until Pick or Back, following the step on your screen; everywhere else
  720p, so the camera works harder only for the shoot. The call is sent at its own size (720p, or 1080p once it
  steps up: #38) (`scaleResolutionDownBy`, refitted after each switch and once more 1 s later). A
  camera that gives 1080p at under 24 frames a second goes back to 720p (smooth video first); a switch that
  hangs is given up after 3 s. Each half is at most 960 × 1080 (a phone held upright is shrunk to fit too). One
  camera shared by two windows of one browser can't change size for one of them: both stay at 720p.
- **Photos never leave your device:** each of you takes your own photo from your own camera (full resolution, each
  half at most 960 × 1080, mirrored as you see yourself), and your partner's half is, until #19, a preview from their video
  on your screen. Both are saved in this browser (IndexedDB), so leaving and coming back keeps them; cleared when
  you start over, and after the booth's 8 hours.

### Pick (#18)

- **Your partner's real photos:** each photo goes straight to your partner's browser as it's taken, over a data
  channel on the video connection (agreed in advance: id 0, part of the first setup). Nothing goes through our
  server. Each browser says what it holds and how many photos it has finished with; each sends what the other is
  missing (your own halves back too, if you come back on a new device). Sent once the room counts a photo for good
  (1 s after it). Everything arriving is checked: counted photos only, at most 2 MB and 1920×1080 (read from the
  JPEG's header before it's opened), real JPEGs, opened one at a time, 2 copies at most; a partner who breaks the
  rules is cut off.
- **The screen:** "Pick your photos". The card is the main thing, on the right, sized first (as big as the
  screen's height and width allow; the Grid's at most half the width): drawn at its real proportions with a thin
  border and gaps, plain white with a black outline, and an empty band (Magnolia and the date first appear on
  Style: #19 P13). On the left, the cameras in the photo's shape (as on the shoot screen) and the shots under them (4 cut and Grid 2 rows
  of 3, 2 cut 2 rows of 2, Polaroid a row of 3; a "Sending…" mark until your partner's half arrives; "This photo
  was lost" if neither browser has a half). Since #19 the cameras are one size on Pick, Style and Done for every layout (`SIDE_CAMERAS_WIDTH`:
  about a third of the width, at most a third of the height tall); the card takes the rest, and the left column
  is as tall as it (`pickGeometry`). Next is at the bottom of that column on the 4 cut (so the strip uses
  the screen's height) and below everything elsewhere; the Grid's card takes at most about half the width.
- **The steps bar** is in the top bar (with Leave booth and the booth code) on every step, so the step itself gets
  the height (on a phone it wraps onto its own line). Click a photo: it goes in
  the earliest empty slot (a full card: select it, then the slot it replaces); or drag it onto a slot; dropping
  on a filled slot swaps; × or dragging it off takes it off. Each photo once.
- **One card, the room decides:** a move names what you saw in the slot, so if your partner got there first,
  yours doesn't count. Every move counts (no half-second gap). Next needs every slot filled and its photos here
  at full quality; both press it (a move clears both); no Back from Pick.

### Style and Done (#19)

- **Style:** "Style your card". Laid out like Pick (the same `pickGeometry`), with the styles where the shots
  were: small cards, 4 to a row, filling the space under the cameras and scrolling up and down (from the user's
  reference), each previewing your card's shape in its colours with its name under it. 8 to start: Black, White (the default), Cream, Pink, Blue, Mint, Slate
  (each with a text colour that reads on it) and **Gradient** (the host's colour at the top fading to the
  guest's; today pink and blue, from `PARTNER_COLOURS`, so chosen colours slot in later). One shared choice,
  refereed by the room like the layout (`set-frame`, only on Style, a half-second gap; a new style clears both
  Dones). Done needs both, for the style you saw (`set-ready.frame`); no Back.
- **Done:** "Your card is ready": the same arrangement, Download where the styles were. Each of you downloads your
  own copy, drawn in your browser from the full photos (`cardImage.ts`: a canvas, then a JPEG at 0.92), never
  uploaded; the opened photos are released and the canvas emptied after (phones have little memory). It waits
  for every photo at full quality ("Getting your photos…"; "A photo was lost…").
- **Go again:** it appears once you've downloaded; both press it on the Done screen (a Ready there); the room starts a new booth on Layout with the
  same layout and sides, and the browsers clear the round's photos (the usual "starting over" rule), so it says
  "Download first".
- **Back to lobby (#25):** next to Go again (Back to lobby on the left, Go again on the right), once you've
  downloaded. Like Go again it needs both of you ("Waiting for Sam…" / "Sam wants to go back to the lobby"); the
  room keeps one choice on the table (`choice`), so pressing the other one isn't agreeing. Alone (nobody else in
  the room, not even a silent connection) it works on your own; Go again waits. In the lobby: the activity,
  colours, names, layout and sides as they were; the round's card and photos are gone (here and in this browser's
  storage), nobody Ready. Off the Done screen the room refuses it.
- **A new person in your partner's seat (#25):** if someone takes your partner's seat without its key after this
  round's photos were taken, the room marks that seat (`newPerson`) and your browser sends them nothing of this
  round (not your halves, not copies of your partner's), even after a reload or if you turn your camera on again
  for them. Your partner back with their own key still gets them; a new round clears the mark.
- **The Done screen is yours:** if your partner leaves on Done, you stay on it (not the invite screen) and can
  still download; Go again waits for them. The card is already in your browser, so nothing new is asked of the
  server.
- **The card on screen is the download:** its border, band and text sizes live in one place (`CARD_FRAME` in
  `packages/shared/src/style.ts`), used by Pick, Style and the download (`cardPlan`). Sizes (#27): 4 cut 2064 × 4876,
  Grid 4149 × 2614, 2 cut 2064 × 2510, Polaroid 2086 × 1434 (3–11 megapixels): each the smallest width where a
  photo's space is exactly 1920 × 1080, so a 960 × 1080 half lands dot for dot; the frame and band are rounded
  down, the photos never. File:
  `magnolia-<layout>-<date>.jpg`.
- **The card's date is the host's:** the host's browser sends its own date (YYYY-MM-DD) with each Ready before
  Style; the room keeps the latest until the shoot starts (the day of the shoot), takes one later only if it has
  none, and accepts it only from the host and only if it's today somewhere on Earth (within a day of the room's
  UTC date, and a real date). Both copies match; until the room has one, each screen shows its own date.

### The lobby (#20)

- **The room's own space:** a new room, and anyone joining it, starts in the **lobby** (a `"lobby"` step before
  the Photobooth's steps), not on Layout. Your cameras, big (as big as fits under the top bar with the cards
  and Ready under them, never smaller than before; the same alone and together); "What shall we do?" and the
  home page's activities as one row of cards that scrolls sideways once there are more than fit (‹ ›, a soft
  fade); Ready (together) or "Send your partner the code or the link (top right) to start" (alone).
- **One shared choice:** the activity (`set-activity`, only in the lobby, only an available one, a half-second
  gap, a new choice clears both Readys); Ready names the activity you saw (`set-ready.activity`); both Ready →
  the activity's first step (the Photobooth's Layout). Nothing of the Photobooth changes in the lobby (layout,
  frame, sides, Back). Only the Photobooth is available; the rest are "Coming soon".
- **One top bar on every room screen:** "← Leave room" on the left; the steps in the middle in an activity;
  "Room" and the code on the right. The code is the copy button ("Copy code HEP-EQS"; its icon is a ✓ for 2 s, no
  "Copied!" text); Copy link only in the lobby; no Share button. The big code block, its Copy code button and the printed link
  are gone. "Leave the room?" asks first.
- **Your partner drops out mid-activity:** you stay on the same screen (their tile: "Sam left. They can rejoin
  with the code."); they come back to the same step (the room keeps it). Anything that needs both waits; a
  shoot still stops (#17).
- **Your name and colour, set in the lobby:** the ✏ on your tag and the 🖌 (first in the cluster on your own
  video: 🖌 🎙 📷) exist only there; the room refuses `set-name` and `set-colour` anywhere else, answering
  with what it refused (`error.about`), so your screen goes back to the room's. In an activity a seat's colour
  stays whoever sits in it; a reconnect with your key keeps the room's name for your seat while someone's in
  the room (names are never stored: #11 P30).
- **The 8 colours** (`packages/shared/src/colours.ts`, the user's order): Blue, Pink, Yellow, Green, Violet,
  Red, Teal, Orange, each with an ink (text) and a tint (tag). Host starts Pink, guest Blue. Never the same:
  your partner's is crossed out (reachable with Tab, not clickable); arriving with a taken colour gives the
  first free one from your starting colour; both clicking one at the same instant, the room keeps the first.
  The room keeps each seat's colour in the booth state (`colours`, null until you arrive); this browser
  remembers your last (`magnolia:colour`) and sends it in the hello. A click shows at once (`colourWish`);
  the browser sends at most one per 250 ms (the last you clicked), and the room keeps a 250 ms gap per person
  and always answers (taken, or "too quickly").
- **Where your colour shows:** your tag (tint and ink), your camera's outline and glow, the Gradient style (the
  host's at the top; its text white or the darker ink, whichever reads better against both: pink and blue keep
  white).
- **No cursors (for now):** your partner's pointer (and a coloured pointer of your own) were built in #20 and
  removed after trying them (the user). If they come back: their own pre-agreed data channel (the photos'
  closes on anything unexpected), two numbers from 0 to 1, about 30 a second.

### The look (#30, "Fusion")

Chosen with the user over 9 rounds of clickable mockups (`exp/ui-directions`, never merged; screenshots in
`docs/specs/30-ui-revamp/`). Soft lilac surfaces on the graph paper, yellow pressable buttons, rounded pills.

- **Tokens only:** every colour is a named token in `apps/web/src/app/globals.css` (shadcn's names plus `edge`,
  `primary-edge` and the graph paper's two lines), with a light and a dark value; components never use raw
  colours (a unit test checks). The older names (`paper`, `ink`, `ink-soft`…) point at the tokens.
- **Type:** Nunito for everything; Caveat only for the "Magnolia" logo (and the card's); Atkinson Hyperlegible
  for the room code (0/O, 1/I/l can't be confused). All bundled at build time (no requests to Google).
- **Press:** pressable things have a lip under them and sink by it (`.press`); with reduced motion they darken
  instead of moving.
- **Dark mode:** follows the device until you choose (☾/☀ in the top bar, the home and the Photobooth page),
  remembered as `magnolia:theme`; a tiny inline script sets the class before the page paints (no flash). A card
  and the Pick card stay white paper in dark mode.
- **The top bar:** frosted glass, sticky, about 64 px tall: the logo; the steps (in an activity); Leave room; the
  room chip ("Room XAP-62S 🔗": pressing it copies the room link and the chip says "✓ Link copied" for 1.6 s); the
  theme switch.
- **Videos:** a 5 px halo in the person's colour, pale when quiet, full and pulsing while they talk (steady with
  reduced motion); camera off is the person's outline in a tint of their colour with a "Camera off" badge; your
  tag (lobby only) lifts and shows its ✎ on hover (always on touch) and opens your **tag menu**: your name (saves
  as you type, 24 characters, an emoji is one), your colour (your partner's crossed out), "Show my local time",
  and on phones your mic and camera. Its name starts with what it shows ("You (Alex), edit your name and
  colour…", for voice control).
- **Local time:** each video shows that person's local time (top right, laptops only), from their UTC offset in
  minutes (`set-time`, also in the hello): -720…+840, at most one change per 250 ms, null when switched off;
  each browser runs its own clock. Never saved (removed with the names when the room is stored).
- **Phones (< 640 px):** no time and no buttons on the videos (a small mic-off icon in the tag); press and hold
  your video (or tap your tag) for the tag menu.

### Since #38 (call quality)

- **Calls adapt** (`features/call/quality.ts`, run by `call.ts` once a second while connected): a direct call
  starts at 720p (2.5 Mbit/s cap, the browsers' default) and steps up to 1080p (4 Mbit/s) after the browser's
  `availableOutgoingBitrate` (the network path in use) is over 4.5 Mbit/s for 5 s in a row, not before 6 s into a
  new or reconnected call; down after 3 s under 4, then 10 s before stepping up again. Chrome reports at most
  ~2.2× what it's sending (~5.1–5.6 at the 720p cap), hence 4.5. Firefox doesn't report it: its calls stay at 720p.
  Phones always 720p. Stepping up switches the camera to 1080p first (only once it really gives 1080p at 24+ fps,
  checked again 1 s later); refused: 720p, another try after 10 s, at most 3 per camera (turning it off and on
  clears that). A call that ends goes back to 720p; on Shoot the camera stays 1080p for the photos (#27).
- **The label:** "1080p" / "720p" in a dark glass pill (like the local time) at the top left of your partner's
  video for 3 s when the picture you receive steps (counted from 720p; a new size must hold 2 readings; at most
  once every 10 s; hidden while the Shoot note is there).
- **"Couldn't connect video.** Some networks (offices, schools, etc.) block it. Please try on another network."
  (Try again under it.) No relay yet (designed in the #38 spec, postponed: Cloudflare needs a card).
- **Sharp from the start:** for the first 10 s of a call (and of your camera back on, a reconnect, a step up),
  the video sender keeps the picture's size (`degradationPreference: "maintain-resolution"`), then goes back to
  the browser's usual `"maintain-framerate"`. Chrome otherwise starts every call at 180p and takes ~12 s to reach
  720p; measured: 720p from the first half second, the same data either way (a weak start looks blocky, not tiny).
- **Asking again (#84 P11, the owner, 2026-12-24):** Chrome's estimate of your upload settles once, a second or two
  into the call, then stays put while the call sends less than its cap allows (measured on CI over 10 calls: 4.3 to
  9.5 Mbit/s, flat for the whole call). Settling under 4.5 kept a fast call at 720p for good. So a call stuck at
  720p, with the estimate between the 720p cap (2.5) and the step-up (4.5), raises its cap to 6 Mbit/s for 3 s at
  the same 720p size, which makes Chrome measure again (it only measures up to a cap above its current estimate:
  1080p's 4 Mbit/s left estimates of 4.2–4.3 stuck, 3 calls in 30 on CI); the usual rule (over 4.5 for 5 s) then decides, so a
  probe never steps up by itself. From 10 s in, at most 3 times a call (each 20 s, then 40 s, after the last ended),
  stopped early when the estimate leaves that range or goes missing. Never on a phone, on a relay (or before the route
  is known), on a connection under the 720p cap, after a step down in this call, or once the camera refused 1080p. At
  most (6 − 2.5) Mbit/s × 3 s ≈ 1.3 MB more each time, under 4 MB a call, directly between your browsers (free).
  A relay would bill for those bytes, so probes skip it.
- **"Photos aren't affected"** is added to the bars' note only on Shoot, where photos are taken (was every
  photobooth step, #36); elsewhere the note just names whose connection it is.
- **Testing aid:** on the development server only, `localStorage["magnolia:dev:uploadMbps"]` pretends your upload
  speed (the real site ignores it). One camera shared by two windows of one browser stays at one size, so trying
  1080p by hand needs two devices.

### Since #36 (polish round 5)

- **Colours:** Blue, Pink, Red, Green, Violet, Baby Blue (`baby-blue`), Lime, Orange (Yellow and Teal gone; Blue
  and Green deeper). The pale ones (Baby Blue, Lime) get a dark tick and cross in the menu.
- **The halo** mixes with white in both themes (dark mode's mix with the page shifted the hue).
- **The countdown** is Nunito with an SVG-filter outline (`#countdown-outline`: grown by 3 px, minus the number),
  so nothing is drawn inside the numbers.
- **Your tag:** the pencil always shows where you can edit it; your tag and the camera and mic buttons lift 2 px
  on hover and push back down when pressed; the colour circles shrink when pressed and tint on hover, and so does
  the local time switch's track.
- **Your own video** has no "Camera off" pill and no muted icon (your buttons show both); your partner's keeps both.
- **Layout's previews** stay white in dark mode (tried dark: the user preferred white there); Pick's are dark.
  **"Magnolia" and the date** are only on Done.
- **Signal bars** (`features/call/signal.ts`, `useConnectionBars.ts`): once a second your browser reads, from its
  own call statistics, what it receives of your partner (short side, frames a second, time since a frame) and what
  it sends (and whether it's holding that back for bandwidth: your upload). Red under 360p, under 12 fps or frozen
  1 s; green at full size (720p, or their camera's most) and 20+ fps; yellow between. A drop shows after 2 s; good
  again: green for 2 s, then gone; a new picture shows at once; an empty reading changes nothing. **On whoever's
  tile it is:** each browser tells the other whether its upload is held back (`{"t":"sending","held":…}` on the
  `info` channel, id 1, beside the camera size; never the room). A poor picture from a partner who's held back is
  theirs ("Sienna's connection"); from one who's sending fine, it's your download ("Your connection"); not known
  yet, both tiles ("The connection"); your own upload held back, yours. The note: "… is weak / okay, photos aren't
  affected" / "… is good" (no photos part in the lobby); on hover or tap, above the tag; on Shoot it opens by
  itself once for red or yellow, at the top of the tile.
  **A known limitation (the owner, 2026-12-25, #84):** when your partner's own computer can't keep up, their browser
  sends fewer frames or a smaller picture (Chrome's reason "cpu", not bandwidth), so it arrives under 20 frames a
  second or under 720p and your bars say "okay" on _your_ tile ("Your connection"), though neither connection is the
  problem. Accepted as it is: the picture really is worse, and it's rare on real devices (seen on busy CI machines).
  The browser test accepts exactly this, read from the sender's own statistics (the reason "cpu", or sending under
  20 frames a second), and nothing else: bars that stay while the sender is at full speed fail it.

### Since #34 (instant stop, faster CI)

- **Stop is instant on both screens:** Stop (or tapping a photo in a Timed run) goes to the room at once; both
  countdowns freeze as soon as the room's stop reaches them. The room keeps every photo whose moment has come on
  its own clock, however recent (a stop 0.1 s after photo 3 keeps photo 3); a browser that hasn't taken its half
  yet (its clock a little behind) takes it when the stop arrives, and one that took a photo the room didn't keep
  throws it away. Leaving, a dropout or a camera turned off keep the 1 s rule (`photoGraceMs`): that person's half
  may never come.
- **Closing the tab mid-shoot is leaving (#80):** a page that's closing can end its camera a moment before its
  connection to the room closes, so it says "camera off" first. If your own camera off stopped the shoot and you're
  gone within 2 s (`cameraOffThenLeftMs`), the room tells your partner you left ("Sam left, so the shoot stopped").
  Only the reason changes: both keep the 1 s rule, so the same photos. A Stop, or your partner's camera off, stands.
- **CI:** the browser tests run in Playwright's own image (pinned by its sha256; a step checks its version matches
  `@playwright/test`), so nothing is installed from Ubuntu's package servers except the sound lane's small
  `pulseaudio`. The camera-and-sound lane is split across 4 machines and the main lane across 8 (#72; was 3 and 4). The look job stays on GitHub's machine (its
  pictures depend on that machine's fonts).

### Since #32 (polish)

- **How things react (round 4):** buttons that do something sink by their 4 px edge when pressed (`.press`);
  things you choose from or open shrink to 97% (`.shrink`: picks, tabs, Get ready's tiles, Pick's photos, the home
  and Photobooth cards); "selected" is a gold ring drawn inside (`.pick-pill` with `data-mine` + `data-theirs`; 1 by
  1 on; the shoot's photo shown big); plain links darken only. A hover tint on everything pressable, only with a
  mouse (`@media (hover: hover)`): darker; in dark mode lighter, and yellow deeper. Every raised edge is 4 px.
- **Stopping keeps the newest photo:** Stop and tapping a photo (during a Timed run) wait until the newest photo is
  1 s old before telling the room (`photoGraceMs`), and freeze your countdown at once. (Changed by #34: the stop
  goes at once, and the room keeps the photo without the wait.)

- **Select while you differ** (lobby, Layout, Style): your Select is for your own pick and counts; changing your
  pick clears only yours; both selected on different ones → the room clears both and sets `booth.clash` ("You both
  need to pick the same one") until either of you picks or selects again. Your partner's pick shows as "Sienna is
  looking at Classic" / "Sienna selected Classic", its name a shortcut to it.
- **No going back from the shoot**, not even on Get ready (the room refuses `step-back` there).
- **Spacing:** "selected" rings are outlines inside the item; every gap under a yellow button counts its 5 px edge.
- **Shoot:** "1/6", Snap; the controls' middle is one fixed width (Snap / Stop / Not ready never push Swap sides);
  the countdown bar sits in the empty line under the heading and drains in one sweep; slots 12 rem, the clicked
  photo up to 24 rem, the cameras `min(52vh × shape, 100vw − 42rem)`; tags and buttons 30 px from the shoot on.
- **Cards:** Grid's gaps are half its edge (102 / 51 px, 4095 × 2558); Polaroid's band is 10% of its width.
- **Words:** four activities (Photobooth; Doodle, Word Chain, Colour Match coming soon); no full stops on the lines
  #32 changed; local time off until you turn it on; your tag shows just your name.

### The steps, since #30 round 3

- **Layout and Style are picked like the lobby:** each of you has your own pick (`booth.layouts`, `booth.frames`);
  the card's layout or style changes once you both picked the same; Select / Done only then, else "Go to Sam's
  choice". Each person's pick at most once per 250 ms. Someone arriving starts on their partner's pick.
- **Layout:** the list shows Classic, Grid, 2 cut, Polaroid; the panel describes your pick and its numbers (photos
  taken, photos you keep); every drawing is the card's own measurements (as downloaded), without logo or date.
- **Style:** tabs Classic (the plain colours) and Your colours (the gradient); small round swatches.
- **Pick:** a dot of whoever placed each photo (`booth.pickBy`; a moved photo keeps its placer); the card is black
  in dark mode.
- **Pick, Style and Done in one arrangement:** cameras stacked on the left, the card in the middle, the heading,
  options and buttons on the right (Lobby and Again on one line). The card can't be dragged out or saved with a
  right-click (screenshots can't be stopped; a watermark is for the pricing PR).
- **Shoot:** photos on the cameras' left, the photo you click on their right; the cameras one size and in one place
  on Get ready and during the shoot.

### The steps, since #30 round 2

- **Coming soon** activities are shown, greyed, but can't be picked (the room refuses them); the lobby's list is
  narrow (18rem) and the panel takes the rest.
- **Layout works like the lobby:** the cameras on top; the layouts in a list on the left (a neutral drawing, all
  the same size, the name and its line), and a panel with a big preview of the card or strip and Select.
- **Get ready and the shoot:** the cameras centred on the page (two halves with a 10 px gap, so the halos sit
  side by side); one controls row under them with the main button exactly in the middle (settings on its left,
  Swap sides on its right); the photo slots in a column on the right (two columns for 5 or 6).
- **The countdown:** a medium, see-through number (an outline) in the middle of the photo, and a yellow bar along
  its top edge draining each second.
- **Pick:** nothing clips the halos; the card is white paper, empty slots grey dashed boxes.
- **Done** (as in the mockup): your videos stacked on the left, the card in a lilac panel in the middle, the
  heading, Download, Lobby and Again on the right; "Download before you leave".
- **The date** on the card is Gaegu (on screen and in the file); Caveat stays for the logo.
- **Local time** only in the lobby; going back to the lobby keeps everyone's setting.
- **Buttons on the video** are flat (no lip), like your tag; on small tiles your tag shows just your dot.

### The lobby, since #30

- **Each of you picks** (`booth.picks`, `set-activity` is now _your_ pick, any listed activity, at most one per
  250 ms each): your dot and your partner's on the pills; agreed, the pill is yellow with both dots. Someone
  arriving starts on the pick of whoever is already there. The panel always describes your pick (two lines, who,
  how long) with Ready when you agree (on an available one), else "Go to Sam's pick: X →" and "Pick the same
  activity to start". Ready names your own pick; the room starts it only when both picks are the same available
  activity. Changing your pick clears both Readys. "What shall we do?" is a heading for screen readers only.
- **Built, hidden until useful:** the group tabs (All, Make, Play, Spend time) appear at 7 activities
  (`TABS_FROM`; since #67: always, see below); **Random** at 2 available (`RANDOM_FROM`). Random is chosen by the room (`roll`, secure random,
  never the one you're both on when there's another, once per room every 3 s), sets both picks and clears the
  Readys; both screens play the same roll (a highlight running through the list, slowing down, about 2.5 s), and
  picks and Ready wait for it. It never starts anything.

### The lobby, since #67 (Versus and Co-op)

- **The tabs, always:** All · Versus (`play`: Colour Match, Suit Yourself, Dialed In) · Co-op (`make`: Photobooth,
  Doodle), on a row of their own above the list and the panel, with **Random** at the row's right end (no longer in
  the panel's corner). A group with nothing in it has no tab (Spend time, today). Each tab keeps your dot and your
  partner's.
- **Random from the open tab:** the `roll` message says the tab (`all` or a group; anything else is a bad message;
  none, from an older page, is All). The room picks from the available ones in that tab (one: that one, even if
  you're both on it; none: refused, "Nothing to pick here yet."), and the roll keeps the tab, so both screens go to
  it, play the roll through its list, and stay there. Still one roll per room every 3 s. The room's list of
  activities has each one's group, and a test checks it against the website's.
- **Sizes:** the cameras are 3.5 rem (the tabs' row) shorter than before, `calc(100dvh - 31rem)`, so the lobby still
  fits 1280 × 800 (measured: nothing to spare, every pick). The list and the panel are as wide as the cameras,
  never narrower than 64 rem (1,024 px); from 1,536 px wide, with the cards at least 68 rem wide (a container
  query: no names cut on a wide, short laptop), the list takes 2 parts to the panel's 3 and its pills go into two
  columns from 5. Layout keeps the old camera height (it has no tabs' row).

### The website side

- `apps/web/src/features/rooms/` is activity-agnostic: the API client (`api.ts`), browser storage (`storage.ts`:
  device ID, seat keys per room, the "Rejoin" offer), the live connection (`connection.ts`), its React hook, and
  the Turnstile widget. The photobooth screens build on it; later activities reuse it unchanged.
- **Room links (#25):** a room is at `/room/CODE` (Copy link, Rejoin, Create and Join all use `roomPath`); the
  Photobooth page stays `/photobooth`. Old `/photobooth/CODE` links get a permanent (308) redirect to `/room/CODE`,
  after the same code check, so it can only ever go to `/room/<a valid code>`; a malformed one gets the "doesn't
  look right" page at the address you opened. The tab title is "Room · Magnolia" (never the code). The words say
  "room" wherever they mean the room (Create a room, Join a room, Room code, the end screens); the activity is
  still the Photobooth.
- **Joining:** the Join pop-up checks the code (so typos and "3 attempts left" stay in the pop-up) and the room
  page then connects using the server's 2-minute join pass, so a busy network isn't asked for a human check twice.
  Creating a room gives the creator a pass too. Opening a shared link checks first, then connects.
- **Reconnecting:** unexpected drops retry quietly ("Reconnecting…") with growing waits, each ±30% so a server
  restart isn't hit by everyone at once, then offer "Try again". Server-chosen endings (session over,
  opened in another tab, seat taken) never retry; each has its own screen.
- **Liveness:** a connection that stops answering pings (2 missed, ~50 s; e.g. a laptop waking from sleep) or never
  lets us in within 15 s is treated as dropped and reconnected, instead of looking connected or "Opening…" forever.
- **Offline/online:** when the device says it lost internet, "Reconnecting…" shows at once and retries pause
  (no attempts used up); when it's back, it reconnects immediately.
- **Rejoin pass:** once you've had a seat, the server lets your device reconnect to (and reload) that booth without
  a counted code check until the booth's 8 hours are up, up to 20 times per 10 minutes per device per booth (past
  that it falls back to a normal check, so a script seated once can't reconnect for free forever). Network-wide
  limits and challenges never interrupt a date. If a direct reconnect can't get in, the next try checks the code
  to learn why (e.g. the booth ended). Temporary answers (server errors, busy-network limits) are retried.
- **Dead connections free their seat:** a connection that hasn't been heard from (no message or keep-alive) for
  90 s no longer counts toward "full", and its seat is freed when someone else joins. Coming back with your own
  key replaces it quietly, so your partner sees no "left, then joined" flicker. Trade-off: a phone locked for over
  90 s (apps' timers pause) can lose its seat, but only to someone else joining, i.e. a leaked code.
- **Blocked storage** (some privacy settings, in-app browsers): seat keys are kept in memory for the visit, so the
  creator is still the host. Expired keys are swept on load, and room pages use a generic title (the code doesn't
  end up in history or screen shares).
- **Human check failures:** if Turnstile can't load (often an ad blocker), the page says so and offers to retry.
- **Leaving** keeps your seat key and only hides the Rejoin card, so coming back with the code puts you in your
  own seat, even if both of you left and the other person returns first.
- **The Rejoin card** shows for 5 minutes after you were last in the booth (as long as an empty booth lasts), so it
  doesn't point at booths that have closed. Browser-side only: no server cost.
- **Seat keys expire after 30 minutes away** (renewed with every keep-alive while you're in the room), so on a
  shared computer the next person can't take your seat later. 30 minutes is longer than an empty room lasts
  (5), so roles still can't swap. Browser-side only: no server cost.
- **Old links:** when a booth ends, the room keeps only a note ("ended") for 24 hours. Opening an old link says
  "This booth has ended" and **doesn't count as a wrong code** (only codes that never existed do). The code isn't given to a new room until the note expires.

### Seats, the host, and reconnecting

Designed for the happy path (no ill intent): **people just join**, with no prompts. The guiding rule for abuse is
"can a bad actor do anything worse than a leaked code already allows?" A leaked code means making a new room anyway.

- **Host = the person who created the room.** What the host gets: whose date is stamped on the strip. (Colours start as host = pink, guest = blue, and will become changeable by everyone. Booth
  choices are group decisions.)
- **Seats and seat keys:** seat 0 is the host's; the rest are guests'. Every seat has one secret **seat key**
  (256-bit) held by whoever sits there: the creator gets theirs from `POST /rooms`, a guest gets theirs on first
  join. Keys are sent only inside the WebSocket `hello`, never in a URL; the room stores only their hashes.
- **Coming back on the same device** (a reload, a Wi-Fi blip, the link, typing the code): the key returns you to your
  own seat, replacing a stale old connection. If both people drop, both get their own seats back in any order,
  so roles never swap.
- **Coming back on a new device** (no key): you just join an empty seat and get a new key; that seat's old key
  stops working (so a dead laptop coming back later can't kick the phone you're now using). The host seat is only
  given out this way once its host has been and gone, and only if no guest seat is free; before the creator first
  arrives it's reserved for their key.
- **Host drops:** the room stays open and the guest stays the guest (no promotion: Wi-Fi blips would keep swapping
  roles and whose date is on the strip).
- **If the old connection still looks alive** (up to ~90 s after a Wi-Fi drop), a new device is told "full" with a
  hint to wait a minute and try again; the server frees seats that have gone silent.
- **Leaked code (accepted):** anyone with the code can take an empty seat, including the host seat while the host
  is away. The partner sees who joined and leaves; the couple makes a new room. No knock/approval step: it added a
  prompt to the common case (laptop died) to defend a rare one.
- **A leaked code:** Leave booth, then create a new booth and share only the new code (the usual bot check and
  daily limits). This replaced **Refresh room** (#15), which did the same thing with much more code.
- **Your name:** shown on your own name tag ("You (Alex)"), which is also how you change it: click it (or Enter),
  type, Enter or click away to save, Esc to cancel. Your partner sees it straight away. The room takes one change a
  second; the website waits that out and sends only your latest name.
- **Hello first:** a connection gets a seat only after its `hello` (name + optional key); silent connections are
  closed after 10 s.

### Suit Yourself (#59)

A card game, refereed by the room like Colour Match (`packages/shared/src/suitYourself.ts`, the promises in
`docs/specs/59-suit-yourself.md`):

- **One real deck:** 52 cards, Ace high, shuffled with the runtime's secure random numbers (whole numbers drawn
  without modulo bias, an unbiased Fisher–Yates). Every drawn card is used up until a reshuffle. The deck's order
  stays in the room: every copy a browser is sent has an empty deck and the number left.
- **A turn:** four trials in order; right keeps the card; wrong sends the run to the used pile and passes the turn
  (the same deck). Equal cards on trials 2 and 3 are free passes. A reshuffle only at a turn's start with fewer than
  10 left (the most one run can use). The starter finishing first gives the other a rebuttal run; both finish, a
  draw. Again: the loser starts; after a draw, random.
- **The clock:** 30 s a pick on the room's clock, starting once the screens have shown what just happened (5.5 s
  opening, 3 s reshuffle, 1.8 / 2.9 / 3.4 s after a right card, a free pass, a miss). One alarm for 1 s after time's
  up; then the room picks at random. 2 time-outs in a row by the same person pause it until Continue. Someone away:
  the clock stands still (Continue then too); back, it carries on.
- **Picks** name how many picks came before them in the game, so a repeat, a second tab or a late copy counts once.
- **The screens (#61)** are the mockup's (`apps/web/src/features/suit-yourself/`): each change the room sends is
  played out with its animations, one at a time; your choices open only when the room will take them (from 1 s
  before its 30 s, not while your partner is away); a reload shows the table as it is now.

### Dialed In (#63)

A listening game, refereed by the room like Colour Match (`packages/shared/src/dialedIn.ts`, the promises in
`docs/specs/63-dialed-in.md`):

- **The note:** the room picks it when you're both ready: 150 × 8^(0.05 + 0.9 × a random number) Hz, so the middle
  90% of the 150–1,200 Hz dial on the scale the ear hears (166–1,082 Hz; the ends can't be used as walls for a free
  100), kept to two decimals. It's sent only as its round starts.
- **The clock:** the room's start time, then 3 s of 3-2-1, the note for 1, 3 or 5 s, then matching for 10, 20 or
  30 s or no limit. The browsers count the moments from the start time; the room sets one alarm, for 1 s after
  time's up. Someone away: the round stands still; back, it carries on.
- **Scoring:** cents (1,200 × log2 of the two pitches): 100 within 10, then a straight line to 0 at 1,200 (an
  octave), one decimal. The higher score gets the point; equal scores go to whoever was closer in cents (to a tenth
  of a cent); exactly as close is a point each; both 0, nobody. First to 3 or 5, at most 5 or 9 rounds.
- **Guesses** are hidden from your partner until both are in, accepted once a round, 150–1,200 Hz, from 0.5 s
  before the note stops to 1 s after time's up; a missing one at that point is no answer (0).
- **The screens and the sound (#65):** carried over from the mockup (`apps/web/src/features/dialed-in/`): a pure
  note in a soft room made in the browser (nothing recorded or sent), one volume kept in the browser (25% to begin
  with), the strings and the blurred bars, the knob, the reveal's lines (three a band, turned one along each round
  and one along for the guest, so never your partner's nor your own last round's). From the 3-2-1 until the reveal
  each browser stops playing the other's voice (the video keeps playing), with a badge on both cameras. Each person
  in their own colour.

### Stacked (#68)

A counting game, refereed by the room like Dialed In (`packages/shared/src/stacked.ts`, the promises in
`docs/specs/68-stacked.md`):

- **The piles (since #74, `docs/specs/74-stacked-random.md`):** built live by the room, a new one every round
  (`packages/shared/src/stackedMaker.ts`). Each pile picks its count evenly from its round's range (pattern rounds:
  how many are missing), then builds a pile with exactly that many cubes that passes the five fairness rules the
  owner found in the mockup (every stack's top shows; it can't be read as a different pile; no false walls; separate
  clumps never touch in the picture; nowhere a cube could hide). The generator works in **slices** (at most 12 checks
  on a 3 × 3 pile, 4 on a 4 × 4, 2 on a 5 × 5, about 2-3 ms) and picks up where it stopped, one slice per alarm,
  alarms chained "now": the free plan allows about 10 ms of computer time a wake-up, and inside it the clock stands
  still, so the work is counted in checks, not timed. Round 1's pile for each level is built when Stacked is picked;
  rounds 2-10 from the game's start (a Hard game: 23 slices on average, at most 37 in 1,000). The room remembers the
  last 30 piles it showed (3 games, a short fingerprint each, forgotten when the room closes) and never shows one
  again. Built piles and seeds stay in the connections' records; a pile reaches the browsers only as its round's 3-2-1
  starts.
- **The bank, a rare fallback:** the fixed set of #68 (`packages/shared/src/stackedSet.ts`, by
  `packages/shared/scripts/make-stacked-piles.ts`, remade with the new generator: 100 different piles for each of the
  10 rounds of each level, each checked by the tests against the five rules). A round takes a random bank pile (not
  one of the last 3 games') only if its pile isn't built in time (under 1 in 1,000 rounds, tested), a pile gives up
  (400 checks, or a slice cut off twice), the room hit its 1,000 slices an hour, or the brake (#40) is on. Each round
  says where its pile came from, and `stacked_done` counts `banked`. Only the room imports the set (87 KB of code).
- **The clock:** the room's start time, then 3 s of 3-2-1, the pile for its round's time (0.6–3.4 s), then counting
  for up to 60 s. The browsers count the moments from the start time; the room sets one alarm, for 1 s after the
  60 s. Someone away: the round stands still; back, it carries on.
- **Counting:** 0–99, once a round, from 0.5 s before the pile is gone to 1 s after the 60 s. Your time is your
  browser's (from the pile being gone to your Lock in), kept if it's 0 to what the room saw + 1 s, else the room's;
  at 60 s your browser locks in what you have; a stuck tab is locked in by the room with 0 at 60 s.
- **Scoring:** your time + 5 s a cube off; the lower total is the round's quicker (equal to a tenth of a second,
  both); the game's 10 totals added up, lowest wins (equal: a draw).
- **The screens (#71):** carried over from the mockup (`apps/web/src/features/stacked/`): the cube drawing, the
  window, the counter on F, J and Space, the padlock and the "Locked in" chip on the camera's bottom edge, the sum
  card, the round pills, who won's tiles, and their `cc-*` CSS; only the looks the owner picked. Every moment comes
  from the room's start time on the room's clock (the 3-2-1, the pile, the 60 s); the browser adds only its own
  moments ("Both locked in!" 0.8 s, the slides, the last round's 6.5 s). Counting sends nothing until Lock in.
- **Live (#73):** fifth on the home page (pink, the cubes; Doodle sixth and blue; six tiles 3 and 3), its own page
  `/stacked` with the mockup's picture of a round on a loop (15.6 s; silent; still with less motion; stopped off screen
  and in a hidden tab), in the lobby's Versus tab and All (Random can land on it), and one `stacked_done` a game from
  the host. The lobby's cameras are 0.75 rem shorter so six games fit 1280 × 800.

### Doodle (#80, part 1)

Drawing together on one page (the promises in `docs/specs/80-doodle.md`; part 1 behind the preview switch):

- **Straight between the browsers:** once you've both pressed Ready on Doodle, your browsers open their own
  data-only connection (no camera needed; STUN only, no relay yet), set up through the room like the call: the room
  passes Doodle's setup messages only while its step is Doodle. Nothing drawn ever goes to the room, so drawing for
  hours costs the room nothing (tested: 0 room messages while drawing).
- **One order for both:** the host's browser numbers every finished action; your own sit on top until their number
  comes back. Undo is your own last 100. Coming back, your browser gets the actions it missed (the last 200 kept) or
  one PNG of the page (at most 8 MB); the host waits for the guest before numbering again.
- **A copy on each device:** IndexedDB, at most 8 MB, written at most once a second, for this room, seat and page
  only; cleared on Leave, when the room ends, and on any visit for copies over 8 hours old or without a seat key.
- **Recent and the eraser's size** (after the owner tried part 1): Recent is 9 slots from the start, a row the colour
  boxes' width, empty ones faint dashed outlines (the text colour at 25 %), newest first, the oldest dropping off
  after 9; presets never go in. The eraser keeps its own size apart from the brush's (starting Medium); a second tap
  opens its sizes (the 3 presets and the slider, no colours); [ and ] change the picked tool's; a small colourless
  badge on its icon shows it in 3 steps, 6, 8.5 and 11 px (`EraserBadge.tsx`, the owner's pick, Steps).
- **Limits both ways** (`doodleMeter.ts`): live 20 messages and 120 points a second, 20 actions a second, 20,000
  finished-stroke points every 10 s, 4 page catch-ups an hour; past twice any of them your browser stops listening to
  that partner's drawing for the connection.

### Doodle (#82, part 2)

The pixel tools and pictures (`docs/specs/82-doodle-pixels.md`; still behind the preview switch):

- **Worked out on your screen, sent as pixels:** the paint bucket (tolerance 48 and the mockup's 3 rings of soft
  edge), the magic wand and Select are worked out from the page as you see it; what they make travels as **pixel
  actions** (`fill`, `cut`, `pic`, `move`), each one number and one undo. Your partner's browser only paints them,
  never works them out again, so both screens end the same, pixel for pixel.
- **Bytes after their message:** an action's heavy part (an area, a picture) follows it on the data channel in whole
  16 KiB pieces, exactly as many bytes as it said. An area is counts or a 1-bit mask, either squeezed (deflate),
  at most 240 KiB, read by our own small inflate that stops at the real size (bombs). A picture is a PNG or JPEG,
  at most 2 MiB and 1600 × 1200.
- **Pictures are checked and re-saved before anything shows:** PNG, JPEG, GIF or WebP by their first bytes (never
  SVG), at most 20 MB and 40 megapixels by the header, then redrawn and re-saved (only pixels leave: no place, time
  or camera), fitted inside 1600 × 1200, at most 2 MiB.
- **The heavy allowance:** 4 MiB at once, then 1 MiB a minute, per person, counted when you make the action; past
  twice it your partner's browser stops listening. At most 8 MiB of pixels wait while your partner is away.
- **Select, as the mockup:** a box or the wand's area; its first drag lifts it into a picture; move, resize from a
  corner (round its middle, at least 3 % wide), turn (snapping within 0.07 rad of square), Delete, Enter, Esc; a
  small icon bar on touch screens. The box, its handles and the wand's tint are in your room colour.
- **Your selection stays** (the owner, after trying part 2) until a click outside it with Select, a new one, Esc or
  Ctrl/Cmd+D, and while it's there your tools work only inside it: strokes are clipped (a box clip in the stroke's
  message; a wand clip as its area after it, a pixel action), the bucket and the wand only inside, the picker
  anywhere. No Move tool: with Select a drag inside moves it; placed, it stays round the placed pixels.
- **Nothing left after a wand delete (#91):** the bucket's flood also compares colours premultiplied (colour ×
  opacity, as you see them; alike either way joins), so nearly invisible is nearly empty; the wand also takes the dust next to its area (opacity 1 or 2
  of 255, which the soft edge's 1 % leaves), so a Delete leaves no pixel of the line and a fill then covers the page.

### Doodle (#83, part 3: live)

Agreeing, the end, and live (`docs/specs/83-doodle-live.md`; P21–P28 of `80-doodle.md`):

- **Clear and Paper need both of you, over the direct channel.** You ask (`ask`), your partner answers (`agree`, `no`
  for Not now) or you take it back (`cancel`). One request of each kind at a time each way; a newer paper request
  replaces the waiting one; both asking the same thing is agreed. The host's browser referees: it numbers the
  `clear` or `paper` that settles the request at the point it was agreed, so both pages clear or change paper at the
  same place in the list. The guest's browser checks it itself agreed (a request it saw and agreed to, or its own),
  so a modified host can't settle a clear or paper you never agreed to. At most 1 ask a second each way: counted by
  the receiver as each arrives, and sent at least 1.25 s apart (asks waiting behind your own actions never go back to
  back). Request ids only need to grow on one connection (a reloaded partner starts again).
- **Finish, Keep drawing and Lobby go through the room**, as the other games' Ready, Again and Lobby: the room's
  Doodle state has a second screen, `done` (the last look); a Ready names its screen. Cancel and Not now drop it on
  both screens. Keep drawing goes back to the same page (the channel and the drawing stay); Lobby ends the page.
  Finish (and the Agree on your partner's) needs the drawing connected, as Clear and Paper do, so both last looks end
  the same; one you've pressed can always be taken back.
- **The last look** (the mockup's `Cards.tsx`): the page as it is, live, so both end the same; "Your Doodle", Save,
  Keep drawing (yellow), Lobby (lilac), the status line in your partner's colour's ink and "How was your date?". Its
  picture is made one at a time (a change while one is being made asks for one more, once).
- **Live:** Doodle is in both activity lists (no preview switch), its home card is sixth and links to `/doodle` (its
  own page with the mockup's loop), and the lobby lists it under All and Co-op. `doodle_done` (one per last look,
  from the host) carries only counts, the paper and the minutes.

## 7. Hosting and cost

| Service                                    | Free allowance (verified 2026-11-29)                                                                                                                                                                                                                                                                                                   | When it costs                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| ~~Vercel Hobby (website)~~ (#44: not used) | 100 GB bandwidth, 1M function calls / month; **non-commercial only**                                                                                                                                                                                                                                                                   | Pro $20/seat/month once monetised   |
| Cloudflare Workers + DOs                   | Two separate pools of 100k requests/day (the Worker's, and the Durable Objects'), 13,000 GB-s/day of server time, 100k storage writes/day (each `setAlarm()` counts as one); fails (no bill) when exceeded. Incoming WebSocket messages count 20:1 as Durable Object requests; keep-alive auto-replies are free (rechecked 2026-12-12) | $5/month minimum + usage            |
| Cloudflare TURN                            | 1,000 GB / month                                                                                                                                                                                                                                                                                                                       | $0.05/GB after                      |
| STUN (Cloudflare/Google)                   | Free, unlimited                                                                                                                                                                                                                                                                                                                        | n/a                                 |
| Later: Supabase, domain, App Store         | 500 MB DB; ~$10–15/yr; $99/yr                                                                                                                                                                                                                                                                                                          | When accounts / launch / iOS arrive |

Moving the website from Vercel to Cloudflare later is ~a day of work as long as we avoid Vercel-only products.

**Which allowance runs out first (#40).** Server time is the tightest: a room awake for an hour uses ~450 GB-s
(128 MB for 3,600 s), so 13,000 GB-s a day is about 29 room-hours. A room sleeps (costs nothing) about 10 s after
its last message, so a date's short bursts (picking, Ready, the shoot) cost little, but before #40 a message every
9 s kept a room awake all hour, and 4 such rooms could use up the day. Requests come in two pools of 100,000 a day
each: the Worker's (every HTTP request and WebSocket join) and the Durable Objects' (each call to a room or a
counter, and incoming WebSocket messages at 20:1). Storage writes count every saved value and every alarm set, so
the room saves its details and budgets only when something changed and moves its alarm only earlier. The limits
in §8 keep any one person, network or room far below these; the brake (§8) stops new rooms at 90% of any of them.

**Free vs paid Cloudflare plan (a decision for launch time, not now).** We stay on the free plan, with no card on
file. Its ceilings are the daily allowances above (server time first); past any of them, requests fail until
00:00 UTC (the app is down, but **nothing is billed**). Our own abuse limits are per person/network and don't need to grow with traffic. Total
capacity does. Before any launch push (a post or video that could bring lots of people at once), decide between
staying free and accepting possible downtime on a viral day, or the $5/month Workers Paid plan (no daily cap,
pennies per extra million requests) plus usage alerts.

## 8. Security, abuse and privacy

Detailed threat model: [`SECURITY.md`](../SECURITY.md). Limits live in
[`packages/shared/src/limits.ts`](../packages/shared/src/limits.ts). Principles:

- **Layered abuse limits**, cheapest first: Cloudflare's edge (floods) → format checks → origin allow-list →
  the brake → Turnstile on create (proves a human) → **per-device** limits users might see → a generous hidden
  **per-network backstop** (an IPv4 address; for IPv6 its household, floor and building) → the free tier's hard
  cap. Per-network alone would block shared networks (schools, offices, mobile carriers) and is easily bypassed by
  bots; per-device alone is bypassed by faking device IDs. Together they cover each other.
- **Wrong codes:** 5 per device (the 1st shows "No booth with that code", then "3, 2, 1 attempts left"), then a
  15-minute block that a correct code can't bypass. Counted per device **and network** together (#40), so a
  stranger who learns your device ID can't lock you out from elsewhere.
- **Per network: allow → challenge → block** (the standard "step-up challenge" pattern, like a login that shows a
  CAPTCHA after failed attempts). Per network per 10 minutes: up to 50 code checks need nothing extra; from 50 to
  200 each needs a passed Turnstile check (real people pass, usually invisibly; scripts can't); past 200 checks are
  refused; and at most 30 a minute (#40), so a script can't use the 50 free ones in one burst. So big shared
  networks (an 80,000-student campus) keep working while bots are stopped, and getting the number "wrong" costs
  real people a quick check, not a lockout. Every check counts (right, wrong or old codes, since #12), checked and
  counted in one step inside the network's counter, so simultaneous bursts can't exceed the limits. Asking for the
  bot check writes nothing (#40: before, each was counted and given back, 2 writes).
- **IPv6 (#40):** every counted action (rooms created, code checks, connections, failed bot checks) adds to three
  counters at once: the household (/64, the limits as written), its floor (/56, 4×) and its building (/48, 20×).
  Over a floor or building limit, a code check needs the bot check, a connection without a pass is sent to a code
  check (with the bot check), and room creation is refused. Rotating through a /48's 65,536 households hits the
  building's limit in about a minute; a home is one household. IPv4: one counter (the address), unchanged.
- **Failed bot checks (#40):** only checks that _fail_ (a made-up answer) are counted: 100 per network in 10
  minutes (IPv6 floor 400, building 2,000) or 5 per device. That device gets no code checks and no room creation for
  10 minutes; that network needs a passed bot check for every check and new room for 10 minutes, and its made-up
  answers meanwhile are refused without being counted again (no writes), so real people on a campus or a phone
  carrier still get through (review). A _missing_ bot check isn't counted: it's
  the website's normal first try on a busy network, and counting it would pause a whole campus. Replaces #11's 20
  failed checks per IP, which let one person's broken browser block a campus.
- **Code checks a day (#40, after the review; the user):** at most 500 per network (IPv6 floor 2,000, building
  10,000); reloads and reconnects with a rejoin pass don't count. Wrong-code checks under the free 50 cost ~2
  writes each, so without it a handful of addresses could use up the day's writes.
- **Join passes:** a successful check gives that device a one-time pass to open that room's WebSocket within 2
  minutes, so the join isn't counted or challenged twice. Without a pass, a join is counted against the network (30
  a minute and 2,000 a day, #40) and then treated like a check, so the WebSocket can't be used to guess codes around
  the challenge. Coming back with a pass (the code check, or a rejoin into your own booth) isn't counted, so a
  campus Wi-Fi blip can't lock couples out. A badly formed code or device ID is refused before anything is counted
  or saved.
- **Creating rooms:** every create needs Turnstile, so the per-network backstop (2,000/day) only stops paid CAPTCHA
  farms. A full network is refused before Turnstile is even asked; a stopped one (made-up answers) needs a real pass.
- **Server time per room (#40):** each message the room receives, and each visit while someone's connected (a code
  check, a connection: the review found a check every 12 s kept a room awake for free), counts the time since the
  room's previous one, at most 10 s (a quiet room sleeps after about that), so a burst of 100 messages in a second
  counts about 1 s. A room may be kept awake at most 20 minutes in each hour (from its first message) and 60 minutes
  in all. Past the hour's 20, the room closes everyone's connections with "This room has been very busy. Please come
  back in N minutes." and turns people away until then; a busy room counts as empty only from when it opens again,
  so it's still there to come back to. Past 60 (or an hour's limit that would outlast the booth's 8 hours), the
  booth ends ("This room has ended", start a new one). Replaces #11's
  wake-ups per seat, which a message every 9 s never triggered. One seat may also sit down (a join, a reconnect, a
  reload) at most 60 times an hour, so a reconnect loop can't burn writes.
- **The brake (#40):** once Cloudflare's own figures for today reach 90% of any free allowance (either request
  pool, server time or writes), no new rooms and no new code checks ("Magnolia is very busy today. Please try again
  after HH:MM.", 00:00 UTC in your own time); everyone already in a room, and anyone back with a pass, carries on.
  Each copy of the server keeps the figures in memory and reads Cloudflare's usage analytics (a read-only token)
  at most every 5 minutes; one shared object would itself stay awake all day. If the figures can't be read, it
  stays as it last was (it never brakes on its own). Off without the `CF_ANALYTICS_TOKEN` and `CF_ACCOUNT_ID`
  settings (your laptop, tests). The query's field names are checked against the real account at the deploy (#42):
  Cloudflare's docs don't list them all.
- **Where limits are enforced:** inside Durable Objects, which process one request at a time, so caps (room size,
  counters) hold under concurrency. Each room is a `Room` object; each hashed device/network is a `Limiter` object.
- **Every limit was checked against both sides**: normal use (never hit) vs abuse (always hit). See `limits.ts` comments.
- **TURN is the only resource that can bill**, so it gets a monthly cutoff below the free allowance.
- **Privacy:** video/photos never touch our servers; display names are held only during a session; rate limits store
  salted hashes of IPs/device IDs, never raw ones, and delete themselves after expiry.
- **Log lines (#40),** for tuning the limits on real traffic: every time a limit says no,
  `{"event":"limit","limit":"<its name in limits.ts>","scope":"device|network|floor|building|seat|room|global"}`;
  when a room ends, `{"event":"room-ended","openMin","awakeSec","messages","writes","reconnects","endedBy"}`.
  Neither has an IP, a device ID, a room code or a name (tested). The deploy turns on Workers Logs to keep them;
  PostHog for website events comes after the deploy.
- **Small fixes (#40):** request bodies are read with a hard stop at 8 KB, even when the size header is missing or
  lies; a full room's one extra hello slot goes to a newcomer if the one holding it hasn't said hello (so a
  stranger with the code can't keep your partner from coming back); a remembered colour the server doesn't know is
  ignored instead of disconnecting you; someone taking over a seat doesn't inherit the last person's local time;
  the worst-case connection record stays under Cloudflare's 2,048-byte limit (tested).
- Public endpoints, no auth needed (anonymous users); the server **fails closed** without its settings, and when
  reached at any address but your own machine (`127.0.0.1` / `localhost`) it also refuses Cloudflare's public test
  bot-check keys and a salt shorter than 32 characters or equal to the example one (#40); dev servers only listen
  on `127.0.0.1`.

### Stats (#52)

[`docs/specs/52-analytics.md`](specs/52-analytics.md). PostHog (free to 1 million events a month, no card; kept in the
US region), **cookieless**: it runs in memory only, so nothing is kept on the device and there's no consent banner; each page
load is a new anonymous visitor. Off unless the build has a project key. The library is bundled with the site
(its slim build without outside scripts, 56 KB compressed: it never loads anything from PostHog); replay, click capture, heatmaps, surveys and flags
are off.

- **What's sent:** exactly 21 events, each with a fixed list of properties and the values each may have
  (`apps/web/src/lib/analytics.ts`); anything else is dropped twice, when tracked and again just before sending.
  PostHog's own address properties become the page's name (home, photobooth, room, privacy): the room page's address
  holds the code. Device type, browser, screen size and the language (`en`) stay. Never: names, codes, keys, device
  IDs, photos, chat, IP addresses (PostHog's "discard client IP" is on and its location lookup off).
- **A date is linked by a booth ID:** 16 random characters the room makes when it's created, given to the creator and
  in each welcome; nothing to do with the code.
- **The server's summary:** when a booth ends, the server sends one `booth_ended` (how long it was open and awake,
  messages, reconnects, why it ended, whether a partner came) to the same project as the website (the free plan has
  one). The key is public (every site's analytics is), so events can be faked; that skews numbers, never costs money.
  A secret stamp on the server's summaries can make real booths countable apart from fakes later.
- **Capped:** 300 events a page load, 10 script errors a page load. About 40 events per person per date (estimate),
  so about 12,000 dates a month free; over it, PostHog stops taking events (no card, no bill).
- **"How was your date?"** 👍 / 👎 at the very bottom of the Done column, once per date per person, then "Thanks! 💛".
- **The privacy page** (`/privacy`): four lines in the owner's words, no contact details, linked only from the home
  page, under the version.

### Since #84 (no flaky tests)

Fixing every flaky test at its cause (`docs/specs/84-no-flakes-faster-ci.md`) found these in the app:

- **A quiet seat at the second Ready (M2).** If your partner's connection had gone quiet (nothing heard for 90 s, not
  yet closed) when the second Ready arrived, both Readys were kept but nothing started, and nothing checked again.
  The room now remembers each connection's last Ready it holds (`lastReady`) and, after any message and after
  sitting back down, checks both-Ready again (`recheckReady`) with exactly those Readys, each checked against the
  current step like any Ready. So a returning partner can't start anything the other didn't agree to, and it starts
  once. No alarm, no new message, no storage write unless a step moves on.
- **Quick changes the room refused are sent again.** The room takes a pick, a layout, a style, a colour, a game's
  settings or your local time at most once per 250 ms per person, timed by when each arrives. The browser now counts
  that gap from when a change really leaves, and a change refused as too quick goes again after the gap (the latest
  only, at most 3 times). The games' settings (Colour Match, Dialed In, Stacked) used to be sent straight away, so of
  two quick clicks your partner saw the first; your local time was dropped without a word. Both are now paced and
  resent like the others, and the room says "too quickly" for them (`about: "settings"` or `"time"`).
- **A call starts at full size** ("keep the size" from the first frame, not from when it connects), and **a saved
  Doodle is only the picture** (Firefox added a private chunk that differed per page).
- **On a phone the connection note fits its tile** (at most the tile's width less its margins), instead of running
  off the screen on a narrow tile.

## 9. Testing

[`docs/TESTING.md`](TESTING.md): unit, component, Workers-runtime integration, e2e in 4 browsers, accessibility,
coverage minimums, and when a change counts as tested enough.

### The browser tests' fast clock (#75)

The browser tests can ask a room to run its game clock 4× faster, so a game's waits (the 3-2-1, the seconds to see
or hear, the time to answer, a turn's 30 s, a reveal's pause) pass in a quarter of the time
(`packages/shared/src/clock.ts`; the promises in `docs/specs/75-faster-tests.md`). It fails closed, with two locks
that must both hold:

- **The room** honours the ask only when the realtime server has `E2E_FAST_CLOCK=true` (set only on the browser
  tests' own `wrangler dev` line in `playwright.config.ts`) **and** is reached at a loopback address (127.0.0.1,
  localhost, [::1]), decided from its own settings and address, never from anything the caller sends
  (`apps/realtime/src/clock.ts`). Only the allowed speeds (1× and 4×); anything else is real speed, with nothing
  said. The speed is set once, when the room is made.
- **The website** follows a room's fast clock only in the tests' own build (`NEXT_PUBLIC_FAST_CLOCK=true`, inlined
  when it's built); a production build with it set refuses to build (`buildChecks.ts`).

In a fast room the room keeps a game clock (`origin + (real − origin) × speed`, from when the room was made) for every
game moment, and sets its alarms back on the real clock; limits, staleness and the 8-hour cap stay real. Since #85
P16 the photobooth's shoot is on the game clock too (each countdown and photo, the 1 s grace, Swap sides' 1 s lock,
a Stop or a dropout counting photos), in the room and on both screens, whose timers and countdown bar wait the real
time (`realMs`); a sleeping tab's 1 s allowance and the flash stay real time. At real speed every game time is the
real time, exactly as before. Each game keeps one real-speed game in
Chrome (Decision 4 of the spec), plus the real-speed timing tests.

**A 2-round Stacked game (#85 P15).** A fast test room may also ask for a 2-round Stacked game (2 is the only other
count; anything else, or no ask, is 10), so Stacked's smoke test reaches who won without playing all 10 rounds in
every browser. It rides on the fast clock's two locks: kept with the room's clock, so it's honoured exactly when the
fast clock is, and a website follows the room's count only in the tests' own build (a production build shows 10
whatever a room says). A short game builds piles for its 2 rounds only. Rounds 3–10 are the same code, played in
Chrome by the real-speed whole game.

### No retries, a quarantine, shards by time (#84)

A browser test gets no retries: a flake is a bug to fix. A test that can't be fixed in the PR
that finds it can go in a quarantine list for at most 7 days; a unit test fails every PR once one expires. The
browser shards are balanced by measured time (`apps/web/e2e/shards.ts`, `durations.json`) on 7 machines plus 2 for
the camera and sound lane; the screenshot comparisons run in the unit job; the iPhone lane runs at the iPhone's own
size. Details in TESTING.md.

### Deploy checklist (from the 5-question review)

Things that can only be verified or configured on the real Cloudflare setup:

1. **Edge rate-limit rule** so floods of junk requests (pre-flights, unknown paths, health checks) are dropped by
   Cloudflare before reaching our code and don't count against the free request quota.
2. **Turnstile hostnames:** restrict the site key to our domain in the dashboard, and have the server check the
   `hostname` in Turnstile's verification response (stops someone harvesting tokens with our public site key).
3. **Log privacy:** configure Workers observability so logs don't keep visitors' IPs, and move the device ID out
   of the WebSocket URL (e.g. into the `hello`), so platform logs can't undo our hashed-only storage.
4. **Capacity math:** each code check is ~4–6 internal requests (device counter, network counter, room; IPv6 adds
   its floor and building counters), i.e. roughly 20,000 checks/day on the free tier. Feeds the free-vs-paid
   decision. Also measure the counters' (`Limiter` objects') own server time, only visible on the real Cloudflare.
5. **Trusted client IP:** `CF-Connecting-IP` is only trustworthy when the Worker is reachable solely through
   Cloudflare (the default). Verify no other route exists.
6. Real Turnstile secret key and allowed origins set as secrets; verify a request without them is refused (and
   that the real site refuses Cloudflare's test keys and a short salt: #40).
7. **Website settings:** `NEXT_PUBLIC_REALTIME_URL` and the real `NEXT_PUBLIC_TURNSTILE_SITE_KEY` set in Vercel
   before building (a production build has no fallbacks). Never set `LOCAL_DEV_IP_LIMITS_PER_DEVICE` on the
   realtime server (it's ignored off localhost anyway), nor `E2E_FAST_CLOCK` (#75: also ignored off localhost) or the
   website's `NEXT_PUBLIC_FAST_CLOCK` (a production build with it refuses to build).
8. **Real-device video check:** a call between an iPhone (Safari) and a laptop on mobile data and on Wi-Fi
   (Playwright's Safari has no test camera).
9. **Content-Security-Policy:** allow scripts/frames from `challenges.cloudflare.com` (Turnstile) and
   `connect-src` to the realtime server's `https://` and `wss://` origin; nothing else third-party.
10. **The brake (#40):** set `CF_ANALYTICS_TOKEN` (read-only analytics) and `CF_ACCOUNT_ID`, then check the
    query's dataset and field names against the real account (until then the brake reads nothing and stays off).
11. **Workers Logs:** turn on `observability` in `wrangler.jsonc` so #40's log lines are kept; check its free
    daily cap and how long it keeps them.

### Known small risks (accepted for now)

- **Leaked codes:** anyone with the code can take an empty seat (including the host seat while the host is away;
  if both of you are away, both seats, which makes them host and revokes your key) and could join/leave repeatedly
  to spam "joined/left" (capped by 30 code checks and connections per network a minute, and 60 seatings per seat
  an hour). The couple makes a new room. Revisit
  with accounts (paired couples won't need codes).
- **Server time, solved by hand:** someone passing the bot check by hand for about 26 rooms (each from different
  devices and networks, past the per-device and per-network limits) can still use up a day's server time on the
  free plan: each room can be kept awake 60 minutes a day (450 GB-s). Before #40 it took 4 rooms. The brake stops
  new rooms at 90%, but rooms already open keep their allowance. Going further means a paid plan or closing the
  busiest rooms at the brake: left for after real numbers.

## 10. Later

Accounts and couple pairing (one account is enough; guests via code) · saved gallery · async activities (daily questions)
· shared backgrounds and face filters (on-device person segmentation) · more frame art · Draw Together, Questions,
Mini-games · iOS app (`apps/mobile` in the same monorepo, versioned separately).

**Later: analytics and tuning the limits.** #40 adds server log lines (each refusal, each room's summary); the
deploy turns on Cloudflare's Workers Logs to keep them; PostHog (free, no card) for website events comes after the
deploy; the limits are tuned about a week after launch. The plan is in
[the #40 spec](specs/40-server-limits.md#later-analytics-so-the-limits-get-tuned-on-real-numbers).

**Later:** see your partner's cursor (over the same direct channel as the photos, so it costs nothing).

**"Hide my location" (later, with guest mode).** A personal toggle that forces your side of the call through the
TURN relay so your partner's browser never sees your IP (rough city / provider). UI: a toggle in the Create/Join
pop-ups (off by default, remembered on the device, worded as "Hide my location from my partner") plus a 🛡 control
in the call bar (reconnects privately in ~1–2 s); if the relay is unavailable it must ask before connecting
normally, never silently expose. Cost: relayed calls use ~1.35–1.8 GB per call-hour. Privacy off ≈ 3,700–7,400
free call-hours/month (only the ~10–20% of calls that need the relay use it); on for everyone ≈ 550–740. Use cases:
couples who met online, guest mode with friends, leaked links, breakups, privacy-conscious users.

## 11. Decision log

| #   | Decision                                                                                                                              | Alternatives considered                                                   | Why                                                                                                                                                                                        |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Next.js + TypeScript + Tailwind                                                                                                       | Keep FastAPI + vanilla TS (LDRbooth)                                      | More marketable; better UI tooling                                                                                                                                                         |
| 2   | Peer-to-peer WebRTC                                                                                                                   | LiveKit (managed SFU)                                                     | 1:1 calls don't need a media server; LiveKit's free tier is capped, ~$50/month+ after                                                                                                      |
| 3   | Realtime server on Cloudflare Workers + DOs                                                                                           | Node + WebSocket on Render/Fly; Supabase Realtime                         | Free tier never sleeps (Render: ~1 min cold start); scales per room; state lives in the room                                                                                               |
| 4   | Next.js backend only for HTTP work later                                                                                              | Do everything in Next.js                                                  | Serverless functions can't hold WebSockets; realtime needs a long-lived server                                                                                                             |
| 5   | Cloudflare TURN                                                                                                                       | Metered, Twilio, Xirsys, self-hosted coturn                               | 1 TB/month free, then cheapest per GB; coturn on Hetzner (~€6/mo) as the fallback                                                                                                          |
| 6   | Vercel for the website                                                                                                                | Cloudflare (OpenNext)                                                     | Best Next.js experience, free; moving later is cheap                                                                                                                                       |
| 7   | Activity-level rooms, built to go platform-level                                                                                      | Platform-level now                                                        | Simpler now; switching later is small by design                                                                                                                                            |
| 8   | MVP = photobooth only                                                                                                                 | All activities first                                                      | Launch sooner, learn from users, later activities reuse the infrastructure                                                                                                                 |
| 9   | Each person captures their own frame and sends it                                                                                     | Capture the partner's incoming video (LDRbooth)                           | Partner frames from compressed video can be blurry and differ between strips                                                                                                               |
| 10  | Mic off by default, with a mute toggle                                                                                                | Mic on                                                                    | Many couples are already on a separate call                                                                                                                                                |
| 11  | Host's date on the strip                                                                                                              | Each viewer's local date                                                  | Across timezones the two strips could show different dates                                                                                                                                 |
| 12  | Layered limits (Turnstile + device + IP backstop)                                                                                     | Per-IP only                                                               | Per-IP blocks shared networks and is easily bypassed by bots                                                                                                                               |
| 13  | Small PRs per piece of a feature                                                                                                      | One PR per feature                                                        | Reviewable, easy to find/undo problems, focused security review                                                                                                                            |
| 14  | 0.x versions until the MVP; version = finished feature                                                                                | A version per PR                                                          | Websites deploy on merge; versions are milestones. Proper release automation matters for the mobile app                                                                                    |
| 15  | Device-level limits + per-IP backstop (IPv6 by /64)                                                                                   | Per-IP only; per-device only                                              | Shared networks vs fake devices: each layer covers the other's weakness                                                                                                                    |
| 16  | 5 wrong codes, countdown from the 2nd, 15-min block                                                                                   | 10 per 10 min; no countdown                                               | Users get warned before they're blocked; 5 is plenty for typos                                                                                                                             |
| 17  | Count IP guesses before the room lookup (atomic) (since #12: every check counts, no refund for real rooms)                            | Count only after a miss                                                   | Security review showed bursts slipped past (120/120 answered); now capped at exactly 50                                                                                                    |
| 18  | Max session stays 8 hours                                                                                                             | 24 hours (for couples who sleep on call)                                  | Owner's call for now; quiet rooms cost nothing, so raising it later is a one-line change. Revisit with video/TURN costs                                                                    |
| 19  | Server fails closed without origins / salt / Turnstile secret                                                                         | Fall back to permissive defaults                                          | A missing secret in production should break loudly, not run unprotected                                                                                                                    |
| 20  | Per-IP code checks: allow 50 → challenge to 200 → block                                                                               | Hard block at 50; much higher hard limits                                 | Fixed per-IP numbers can't fit both one home and a campus. Challenging instead of blocking makes "wrong" numbers harmless to real people                                                   |
| 21  | Create-room IP backstop 2,000/day                                                                                                     | 100/day                                                                   | Every create already needs Turnstile; 100 would block big shared networks                                                                                                                  |
| 22  | Stay on the free Cloudflare plan; revisit before launch                                                                               | Paid plan now                                                             | Worst case on free is downtime, never a bill. Decide on $5/month when promoting                                                                                                            |
| 23  | Host = creator; a secret key per seat instead of "first to connect"                                                                   | First to connect is host                                                  | An intruder could become host in the creator's first second; Wi-Fi blips could swap roles                                                                                                  |
| 24  | (Removed in #15, see 68) "Refresh room": remove others + new code (host only)                                                         | Kick only; kick + lock                                                    | Kicking is pointless with a leaked code; locking keeps the leaked code alive and blocks the real partner                                                                                   |
| 25  | A new device just joins an empty seat (new key, old one revoked)                                                                      | Knock and the partner approves (built, then cut)                          | Seamless happy path. A leaked code means a new room anyway, and the guest seat was already open to anyone before the partner arrives                                                       |
| 26  | Guest is never promoted when the host drops                                                                                           | Pass host to whoever is left                                              | Wi-Fi blips would keep swapping roles and whose date is on the strip                                                                                                                       |
| 27  | Only failed bot checks count toward the per-network cap, after they fail                                                              | Reserve every check first                                                 | Reserving first throttled real people creating rooms at the same moment on busy networks (found by a test)                                                                                 |
| 28  | Hide-my-location toggle: later (with guest mode)                                                                                      | Now; always on                                                            | Couples mostly trust each other; relaying everything would cut free call-hours ~5-10×                                                                                                      |
| 29  | (Removed in #15, see 68) Refresh room stays host-only                                                                                 | Either person can refresh                                                 | Owner's call: one clear person in charge. An intruder in the host seat is the accepted leaked-code case                                                                                    |
| 30  | Colours: host pink / guest blue for now, changeable by everyone later                                                                 | Colour tied to role forever                                               | Colour is personal, not a permission                                                                                                                                                       |
| 31  | Seat keys in localStorage, per room, forgotten after 8 h or on leaving                                                                | sessionStorage; cookies                                                   | Must survive closing the browser (laptop died) but not outlive the room; never sent automatically like cookies                                                                             |
| 32  | Check in the Join pop-up, then use the join pass on the room page                                                                     | Connect straight away and report errors there                             | Wrong codes stay in the pop-up with the countdown; busy networks only see one human check                                                                                                  |
| 33  | Test browsers count as separate networks via a localhost-only switch                                                                  | Raise limits in tests; one test at a time                                 | Tests exercise the real limits; the switch can't affect production                                                                                                                         |
| 34  | A stand-in Turnstile in browser tests, plus one real-widget test                                                                      | Real widget everywhere                                                    | Fast and reliable in 4 browsers, while still proving the real integration                                                                                                                  |
| 35  | Reconnect with growing, randomised waits, then "Try again"                                                                            | Fixed retry interval; retry forever                                       | Avoids everyone reconnecting at the same instant after a restart, and stops a dead connection from retrying all night                                                                      |
| 36  | Ended codes are remembered for 24 h and answer "ended" ("refreshed" went with Refresh room, #15)                                      | Treat them as unknown codes; count silently                               | An old link isn't a guess, so it shouldn't use attempts; also stops a retired code going to a stranger while old links are around                                                          |
| 37  | Leaving keeps the seat key; only the Rejoin card is hidden                                                                            | Forget the key on leave                                                   | Forgetting it let roles swap when both left and the partner came back first (found by hand-testing)                                                                                        |
| 38  | Ping watchdog + 15 s join timeout                                                                                                     | Trust the browser to notice dead connections                              | Half-open connections after sleep can look alive for minutes (found by the independent review)                                                                                             |
| 39  | Seat keys forgotten after 30 min away, renewed while in the room                                                                      | 8 hours; a "forget this device" button                                    | Shared computers get a short window, with no extra step for anyone and no server cost (owner's idea)                                                                                       |
| 40  | React to the browser's offline/online events                                                                                          | Rely on the ping watchdog alone                                           | Found by the offline e2e test: noticing took ~1 min, and retries were used up while offline                                                                                                |
| 41  | Every code check counts per network (50 free → challenge → 200 blocked)                                                               | Only wrong codes count                                                    | One known code could otherwise be hammered for free and burn the free tier (found by the independent review)                                                                               |
| 42  | Rejoin pass: seated devices reconnect without a check for the booth's lifetime                                                        | Check on every reconnect                                                  | Busy-network limits, challenges and server hiccups could end a date; reconnects also cost less                                                                                             |
| 43  | Free seats silent for 90 s (checked on join/check, no extra alarms)                                                                   | A timer per room; trust the runtime                                       | Dead connections kept the booth "full"; a periodic timer would cost a request every minute per room                                                                                        |
| 44  | Cap rejoins at 20 per 10 min per device per booth; reloads use the rejoin pass                                                        | Unlimited rejoins; always check on reload                                 | A seated script could otherwise reconnect for free all day; reloads shouldn't hit busy-network challenges (final review)                                                                   |
| 45  | Empty booths close after 5 min (was 10); Rejoin card shows for 5 min                                                                  | 10 min; check the booth from the lobby                                    | Long enough for both dropping at once or an accidental close; a lobby check would cost requests for little gain (owner's call)                                                             |
| 46  | (Removed in #15, see 68) Refresh room counts toward the daily room limits                                                             | Free refreshes (max 5 per booth)                                          | Otherwise one create + 5 refreshes made 6 rooms for the price of 1                                                                                                                         |
| 47  | Consent first: nothing is sent and no video connection exists until you press Turn on camera                                          | Connect as soon as the partner arrives                                    | Otherwise a partner (or a stranger with a leaked code) turning their camera on makes your browser share its addresses without your click                                                   |
| 48  | Host always offers, guest only answers                                                                                                | "Perfect negotiation" (either side may offer)                             | Both joining at once made Chrome fail ~1 in 3 times in repeated tests; one fixed offerer can't collide                                                                                     |
| 49  | Per-seat message budget (1,000/hour, kept with the connection)                                                                        | Per-room budget; per-connection budget                                    | Per-room would let an intruder's flood cut off the real partner; per-connection resets on every reconnect                                                                                  |
| 50  | Over the message budget: closed, and the website doesn't auto-reconnect                                                               | Reconnect like any drop                                                   | Reconnecting went straight back over budget: an endless loop of requests and storage writes (independent review)                                                                           |
| 51  | A wake-up budget per seat (120 an hour), on top of messages                                                                           | Messages only                                                             | Server time is the tightest free limit; one message every ~10 s keeps a room awake all hour (independent review)                                                                           |
| 52  | A seat takeover ends your call until you click again                                                                                  | Keep sharing with whoever sits there                                      | Otherwise an earlier click would send your camera to a stranger with a leaked code (independent review)                                                                                    |
| 53  | Cloudflare's STUN only                                                                                                                | Cloudflare + Google                                                       | Every STUN server sees users' IPs; we already rely on Cloudflare (independent review)                                                                                                      |
| 54  | One button, Turn on camera (no sound-only option)                                                                                     | Join call + Join with sound only                                          | The booth is about video; couples already have a call app. Built sound-only, tried it, removed it (simpler, one clear action)                                                              |
| 55  | The host's setup always has a sound and a video slot                                                                                  | Add slots when a camera appears                                           | Adding a slot needs a new setup, which only the host may start (decision 48); a fixed pair lets either of you add a camera any time                                                        |
| 56  | No camera: say why and offer Try again                                                                                                | Fall back to sound only                                                   | Without video there's no photobooth                                                                                                                                                        |
| 57  | Host left, guest right, everyone mirrored, on both screens                                                                            | Zoom style (you on the left, only your preview mirrored); nobody mirrored | The photo strip must be exactly what each person saw, so both screens must match; Zoom style makes the two screens mirror images                                                           |
| 58  | Five layouts in two print sizes: strips (4-cut, 3-cut) and cards (2-cut, Grid, Polaroid)                                              | One size for all                                                          | Like a real photobooth: strips print as a pair on 4×6; cards are a full 4×6 with bigger photos (decided with the user)                                                                     |
| 59  | The room's answer is what both screens show                                                                                           | Show your click straight away                                             | Two people clicking at once could otherwise see different layouts; the room orders changes                                                                                                 |
| 60  | Layout and sides kept with the connections; saved in the existing "empty" write                                                       | A storage write per change                                                | Storage writes are a free-tier limit; nothing new to write per change                                                                                                                      |
| 61  | Changes within half a second (room-wide) are ignored                                                                                  | No limit; a per-person limit                                              | Stops flickering and click fights; a person never needs two changes in half a second                                                                                                       |
| 62  | A steps bar from the first step                                                                                                       | Add it with the Shoot step                                                | Shows the whole journey from the start (decided with the user)                                                                                                                             |
| 63  | The website paces its messages to 80% of the room's flood limit                                                                       | Raise the limit; trust the client                                         | An honest user was being kicked by our own abuse limit; pacing keeps the limit tight for attackers and invisible for people                                                                |
| 64  | Videos left, steps right once both are here; big code only while alone                                                                | One long scrolling page                                                   | The main action was at the bottom of a scroll; the code only matters while inviting (decided with the user)                                                                                |
| 65  | Both press Ready to move on                                                                                                           | Either presses Next; only the host                                        | Nobody gets rushed into the shoot (decided with the user)                                                                                                                                  |
| 66  | Ready has no half-second gap; a new layout clears Ready                                                                               | Gap for everything; keep Ready                                            | Two Readys at once must both count; you should agree on the final layout                                                                                                                   |
| 67  | The panel lines up with the videos (side by side from 1280px; compact two-column layouts)                                             | Panel under the videos on every screen; side by side from 1024px          | Laptop first (the user); below 1280px the videos shrink and the panel can't line up, so it stacks there                                                                                    |
| 68  | Remove Refresh room (website and server); a leaked code means leaving and making a new booth                                          | Keep it                                                                   | Leaving and creating does the same job (the user, after #14); less code to attack and maintain                                                                                             |
| 69  | Edit your name from your own name tag                                                                                                 | A "Your partner sees you as… · Edit name" line under the booth            | Less on screen; you change your name where it's shown (the user)                                                                                                                           |
| 70  | Bigger layout cards (and a wider page) from 1440px                                                                                    | One size everywhere                                                       | Most laptops are 1440px+ at their default sizes, and the bigger cards fit there (the user)                                                                                                 |
| 71  | The tests' human check is a local stand-in server, loaded by address                                                                  | Intercept the browser's request to Cloudflare                             | Desktop Safari sometimes never finished the interception on a busy Mac; a plain local address can't stall that way                                                                         |
| 72  | A human check that never loads says so after 15 s, with Try again (a fresh copy)                                                      | Wait forever; a shorter limit                                             | Stuck on a greyed-out button helps nobody; 15 s won't cry wolf on a slow phone connection (the user)                                                                                       |
| 73  | Specs for every PR, written after the fact for #1–#13; their untested promises got tests                                              | Specs only from now on                                                    | Every behaviour traces back to a promise and a test (the user)                                                                                                                             |
| 74  | Browser tests run against the production build, locally too                                                                           | The dev server locally (production only on CI)                            | The dev server's first-visit builds left pages dead for a minute under load (the mass Safari failures); faster too (~77 s vs ~108 s)                                                       |
| 75  | The room referees the shoot with a start time and a count, no timers                                                                  | A server timer per photo                                                  | A shoot costs a few messages and never keeps the room awake; both screens run the same rules from the same start time                                                                      |
| 76  | A photo counts only if a stop came at least 1 s after it; no swap in the last 1 s                                                     | Count whatever each browser took                                          | Both screens always end up with the same photos and sides, whatever the network delay                                                                                                      |
| 77  | Each of you takes your own photo; your partner's half is a preview from their video until #19                                         | Capture both from the video                                               | Your own camera is sharp; the partner's video is compressed (the real one is sent directly in #19)                                                                                         |
| 78  | Photos kept in this browser (IndexedDB), cleared on starting over and after 8 h                                                       | Memory only; upload them                                                  | Leaving and coming back keeps them (the user); nothing is uploaded                                                                                                                         |
| 79  | Halves only; four layouts; layout + 2 extra photos, no retakes                                                                        | Halves or Full; six layouts; retakes                                      | Full looked worse; simpler for now; the extras are the retakes (the user)                                                                                                                  |
| 80  | The anti-flicker gap is per kind (layout, sides, step)                                                                                | One gap for every booth change                                            | A layout picked right after Back was ignored; same-kind changes still can't fight                                                                                                          |
| 81  | Tests check the human check with a local stand-in (only `http://127.0.0.1` is accepted)                                               | Cloudflare's always-pass test secret over the internet                    | A slow network moment hung "Create booth" past the tests' 5 s; a loopback-only rule means it can't redirect real checks                                                                    |
| 82  | Photos go straight between the two browsers over a data channel on the video connection                                               | Upload them to storage (R2) and download                                  | Free and private (nothing on our server); the connection already exists; storage would cost writes and hold photos                                                                         |
| 83  | Each photo is sent as it's taken, not when you reach Pick                                                                             | Send everything at Pick                                                   | Pick has nothing to wait for; same code, earlier                                                                                                                                           |
| 84  | One shared card, the room referees; a move names what you saw there                                                                   | Each picks their own card                                                 | One print for you both, like the layout; the same-instant race has one answer                                                                                                              |
| 85  | A received photo's size is read from the JPEG's header before it's opened                                                             | Open it, then check its size                                              | A tiny file can claim a huge picture: opening it first could freeze the tab                                                                                                                |
| 86  | The cameras stay on Pick, small                                                                                                       | Only the card and the photos                                              | You'd lose your partner's video and sound while choosing                                                                                                                                   |
| 87  | On Pick the card is drawn from its photos (thin border, a short Magnolia + date band)                                                 | The print's shape (2×5 in strip, 4×5 / 6×4 cards)                         | The print shapes left big empty bands; real strips have a thin border; print sizes are settled with Style and Download                                                                     |
| 88  | 8 styles (7 plain colours from the user's reference, and Gradient: your two colours) as preview cards in a sideways-scrolling row     | 3 frames as swatches; colour circles                                      | Like the reference; room for more styles later; Gradient follows your own colours once you can choose them (the user)                                                                      |
| 89  | Both press Done to lock the frame; then each downloads their own copy                                                                 | Download straight from Style, no waiting                                  | You agree on the final card first (the user)                                                                                                                                               |
| 90  | The download is exactly the card on screen (its own proportions), drawn in your browser                                               | Print shapes (2:5, 3:2, 4:5, 4:3); drawn on a server                      | What you see is what you get; nothing uploaded, no server cost                                                                                                                             |
| 91  | The card's date is the host's (the day of the shoot), checked by the room                                                             | Each person's own date                                                    | Both copies match across time zones (the user); a host can only choose a date that's today somewhere                                                                                       |
| 92  | Go again: both press it; a new booth with the same layout and sides                                                                   | Back to the lobby; a fresh booth with the defaults                        | Another round together without re-choosing (the user); the extras clear as when starting over                                                                                              |
| 93  | Your partner leaving on Done doesn't take the Done screen away                                                                        | Back to the invite screen, as on every other step                         | The card is already yours, in your browser (the user); costs nothing, opens nothing new                                                                                                    |
| 94  | The cameras are one size on Pick, Style and Done, whatever the layout; the card takes the rest                                        | Cameras sized per layout so the columns end level                         | The camera jumping in size between layouts felt off (the user); the card still fills the screen                                                                                            |
| 95  | Go again only after you've downloaded; no branding on Pick                                                                            | Go again from the start; Magnolia and the date on Pick                    | Nobody starts a new round before keeping this one; the branding comes with the style (the user)                                                                                            |
| 96  | A lobby: you meet, choose an activity and both press Ready; the room starts there                                                     | Straight into the Photobooth when your partner joins                      | The room becomes the hub for a date with more than one activity (the user)                                                                                                                 |
| 97  | The activities as a row of cards under big cameras, scrolling sideways                                                                | A panel on the right scrolling up and down, like Layout                   | Tried both; few activities so far, and bigger cameras matter more (the user)                                                                                                               |
| 98  | One top bar everywhere; the code is the copy button; Copy link only in the lobby                                                      | The big code block while alone; separate Copy code                        | Less on screen; you invite your partner from the lobby (the user)                                                                                                                          |
| 99  | Your partner dropping out mid-activity leaves you where you are                                                                       | Back to the invite screen                                                 | They can rejoin with the code to the same step (the user)                                                                                                                                  |
| 100 | 8 colours each, never the same, set only in the lobby; the room referees and always answers                                           | Pink and blue fixed; colours changeable anywhere                          | Your own colour, without clashing; nothing changes under you mid-activity (the user)                                                                                                       |
| 101 | No cursors for now (your partner's pointer, a coloured pointer of your own)                                                           | Both, built and tested in #20                                             | Tried them and didn't like seeing them (the user); easy to bring back                                                                                                                      |
| 102 | Back to lobby needs both of you (alone: on your own); Back to lobby on the left, Go again on the right                                | Whoever presses it goes back alone                                        | Going back clears the round's photos: one press could cost your partner a card they haven't downloaded (the user)                                                                          |
| 103 | Rooms at `/room/CODE`; old `/photobooth/CODE` links redirect permanently; "room" in the words                                         | Keep `/photobooth/CODE`                                                   | A room isn't only the Photobooth now there's a lobby; links already shared keep working (the user)                                                                                         |
| 104 | The room marks a seat taken by someone new mid-round; the other browser withholds that round's photos                                 | Only the call stopping on a takeover (#19's known gap)                    | The mark survives a reload; the photos are yours and your partner's, not a stranger's                                                                                                      |
| 105 | 1080p only on the Shoot step; the call still sent at 720p                                                                             | 1080p for the whole room; a sharper call                                  | Sharper photos with the camera working harder only for the shoot (the user); the call looked the same in the A/B test                                                                      |
| 106 | Cards sized so each half is 960 × 1080 dot for dot; frame and band rounded down                                                       | Round card sizes; shrink the photo 1–2% to keep the band exact            | Nothing in a photo is resampled; the band moves by under 1 dot (the user)                                                                                                                  |
| 107 | Under 24 frames a second at 1080p, back to 720p                                                                                       | Keep 1080p whatever the frame rate                                        | Smooth video matters more than sharper photos                                                                                                                                              |
| 108 | The "Fusion" look, with tokens for light and dark                                                                                     | A clean neutral theme (Atelier); a playful one (Town, Vending)            | Chosen by the user over 9 rounds of mockups; tokens make dark mode a second set of values                                                                                                  |
| 109 | Dark mode in the revamp, following the device until you choose                                                                        | A later PR; light only                                                    | The user folded it in for 1.0; the tokens were designed with both                                                                                                                          |
| 110 | The room code is the copy button, and it copies the link                                                                              | Copy code and Copy link buttons                                           | One control; the link has the code and opens straight into the room                                                                                                                        |
| 111 | Name, colour and local time in one tag menu                                                                                           | The inline name box and the brush panel                                   | One place to edit yourself; the ✎ says it's editable                                                                                                                                       |
| 112 | Each of you picks; start when you agree                                                                                               | One shared choice either of you changes                                   | You see where your partner is without being moved; needed for the dots and Random                                                                                                          |
| 113 | Tabs and Random built now, hidden until useful                                                                                        | Build them with the second activity                                       | The user: built while the design is fresh, so it isn't forgotten or redesigned                                                                                                             |
| 114 | Local time as an offset only, on by default                                                                                           | A city or time-zone name; off by default                                  | The charm of 'their morning' with the least information; one tap to hide                                                                                                                   |
| 115 | Only shadcn's Popover; our own buttons, inputs and dialog kept                                                                        | Every shadcn component                                                    | Ours already pass the accessibility checks with tests; the Popover added what we lacked                                                                                                    |
| 116 | Coming soon shown but not clickable                                                                                                   | Clickable to read about it; hidden in the lobby                           | The user: no point advertising what you can't use there; the home page advertises                                                                                                          |
| 117 | Layout and Shoot follow the lobby's pattern                                                                                           | Side panel next to the videos                                             | One consistent way to choose; a picture of the card says more than words                                                                                                                   |
| 118 | A see-through countdown and a draining bar                                                                                            | A big solid number; a pill above                                          | The user, from a side-by-side preview: you still see yourselves                                                                                                                            |
| 119 | Gaegu for the date                                                                                                                    | Fraunces, Quicksand, Nunito, Cormorant, Comfortaa                         | The user, from six on the same card                                                                                                                                                        |
| 120 | Local time only in the lobby                                                                                                          | Everywhere                                                                | It distracts while you pose                                                                                                                                                                |
| 121 | Layout and Style picked like the lobby                                                                                                | One shared choice either of you changes                                   | The user: you both should agree, and see where the other is                                                                                                                                |
| 122 | Pick, Style and Done share one arrangement                                                                                            | Each step its own layout                                                  | The user: the cameras shouldn't move between steps                                                                                                                                         |
| 123 | Small tiles keep the buttons and shorten your name                                                                                    | Hide the buttons; show only a dot                                         | The user chose                                                                                                                                                                             |
| 124 | Select works while you differ; both selecting different ones clears both, with a message                                              | Select only once you agree (a Go to button)                               | The user: pressing Select should never just do nothing                                                                                                                                     |
| 125 | The partner's pick's name is the shortcut ("Sienna is looking at **Classic**")                                                        | A separate Go to button                                                   | The user                                                                                                                                                                                   |
| 126 | No Back from the shoot                                                                                                                | Back on Get ready before any photo                                        | The user                                                                                                                                                                                   |
| 127 | Style colours as rounded squares                                                                                                      | Card thumbnails; round swatches                                           | The user: thumbnails were too small to tell apart; circles looked like the people's dots                                                                                                   |
| 128 | Local time off by default                                                                                                             | On (#30)                                                                  | The user                                                                                                                                                                                   |
| 129 | Grid: thinner gaps, the same edge                                                                                                     | The same border everywhere                                                | The user: the border inside looked too thick                                                                                                                                               |
| 130 | Real-code mockups on a throwaway branch, screenshotted for the spec                                                                   | Drawings                                                                  | Corrections land once, on the real thing                                                                                                                                                   |
| 131 | Press down for actions, shrink for choices, gold ring for selected, quiet links                                                       | One press style for everything                                            | The user, screen by screen (round 4)                                                                                                                                                       |
| 132 | Every raised edge 4 px                                                                                                                | Yellow 5 px                                                               | A button grew as it turned yellow                                                                                                                                                          |
| 133 | Stop waits (at most 1 s) to keep the newest photo                                                                                     | Drop a photo under 1 s old                                                | Tapping a photo to stop would have deleted it                                                                                                                                              |
| 134 | The code box never hints at what codes contain                                                                                        | A live "codes never use 0, O, 1, I"                                       | The user: it narrows a guesser's search                                                                                                                                                    |
| 135 | Stop keeps every photo whose moment has come (room's clock), sent at once                                                             | Wait until the newest photo is 1 s old (#32)                              | Both screens freeze together; a browser missing its half takes it when the stop arrives                                                                                                    |
| 136 | Dropouts and camera-off keep the 1 s rule                                                                                             | Instant for every stop                                                    | The person who left can't send their half: a newer photo would be half-empty                                                                                                               |
| 137 | Browser tests in Playwright's image, pinned by sha256, version checked                                                                | Install the browsers' system packages each run (once stalled 13 min)      | Faster and steadier; the pin means the image can't change under us                                                                                                                         |
| 138 | Dark halo mixed with white (like light mode)                                                                                          | Mix with the dark page (#30)                                              | The dark mix shifted hues (green and lime looked teal)                                                                                                                                     |
| 139 | Countdown outline from an SVG filter                                                                                                  | A text stroke; another font                                               | A stroke traces overlapping strokes inside numbers; the filter keeps Nunito                                                                                                                |
| 140 | Signal bars judge the picture (size, fps, freezes), in the browser                                                                    | Network stats (loss, delay); nothing                                      | What you see is the picture; no server cost                                                                                                                                                |
| 141 | Green = 720p at 20+ fps, or the camera's most                                                                                         | 30 fps; 540p                                                              | A dim room slows cameras to ~15–24 fps on fine internet; 540p hides a real drop                                                                                                            |
| 142 | Camera size over a direct data channel                                                                                                | Through the room; not at all                                              | Free and private; without it an old webcam shows yellow forever                                                                                                                            |
| 143 | Direct calls step 720p ↔ 1080p by the browser's own upload estimate (#38)                                                             | Always 720p (#27); always 1080p                                           | Direct video is free; 1080p only when the upload has room, phones stay at 720p                                                                                                             |
| 144 | Step up over 4.5 Mbit/s (5 s), down under 4 (3 s), 10 s wait                                                                          | Over 5 (agreed first); 15 s wait                                          | Measured: Chrome reports at most ~2.2× what it sends (~5.1–5.6 at 720p); the gap and the wait stop flip-flops                                                                              |
| 145 | "1080p" / "720p" label, dark glass pill, 3 s                                                                                          | "HD"; white pill with arrows; text only                                   | 720p is HD too; matches the local time (video info); the user's pick from 3 mockups                                                                                                        |
| 146 | Relay (TURN) postponed (#38)                                                                                                          | Build it with a card on file                                              | Cloudflare needs a card and has no spending limit or usage email for it; the design is kept in the #38 spec                                                                                |
| 147 | Real-browser quality test with Sam in a second browser                                                                                | Two contexts of one browser                                               | A shared camera stays at one size, so it could never step up                                                                                                                               |
| 148 | Keep the picture's size for the first 10 s of a call and after each step up                                                           | Chrome's default (tiny first, ~12 s to 720p); always keep the size; 5 s   | Measured 720p in 0.5 s instead of 12.5 s with the same data; after 10 s the usual way, so a weak connection isn't choppy all call; 10 s leaves the speed estimate time to climb (the user) |
| 149 | Awake time per room: each message counts the gap since the room's last one (at most 10 s); 20 min an hour, 60 a day (#40)             | Wake-ups per seat (#51)                                                   | A message every 9 s never counted as a wake-up, so 4 rooms could use the day's server time; a best guess, tuned on real logs (the user)                                                    |
| 150 | Only failed bot checks counted: 100 per network, 5 per device in 10 min, then 10 min without code checks or rooms                     | Counting missing ones too; 20 failed per IP (#27)                         | A missing one is the website's normal first try on a busy network: counting it would pause a whole campus; per device, so one broken browser can't block a campus                          |
| 151 | The brake at 90% of any free allowance: no new rooms or code checks until 00:00 UTC                                                   | No brake (the free plan just stops at 100%)                               | Dates already going carry on (the user)                                                                                                                                                    |
| 152 | The brake's figures kept per server copy, read at most every 5 min                                                                    | One shared object holding them                                            | Asked on every check, that object would itself stay awake all day (~80% of the server time)                                                                                                |
| 153 | 2,000 connections per network a day (30 a minute); passes not counted                                                                 | No daily cap; counting every connection                                   | A date uses 5–20; a busy campus fits; a Wi-Fi blip doesn't lock couples out (the user)                                                                                                     |
| 154 | IPv6 counted per /64, /56 (4×) and /48 (20×); over the wider ones, a bot check                                                        | /64 only; blocking the wider groups                                       | A /48 holds 65,536 households; a big shared network at worst sees a bot check (the user)                                                                                                   |
| 155 | 30 code checks a minute per network, on top of 50 → 200 per 10 min                                                                    | The 10-minute limits only                                                 | A script could use the 50 free checks in one burst                                                                                                                                         |
| 156 | A busy room counts as empty only from when it opens again                                                                             | Empty from when the last person left                                      | Otherwise it'd be deleted after 5 min, and "come back in N minutes" would point at nothing                                                                                                 |
| 157 | A newcomer takes the hello slot from a connection that hasn't said hello                                                              | Refuse the newcomer (#11)                                                 | A stranger with the code could keep your partner from coming back, 10 s at a time                                                                                                          |
| 158 | Test bot-check keys and a short or example salt refused off 127.0.0.1                                                                 | Trust the deploy checklist                                                | A copy-pasted development setting can't reach the real site                                                                                                                                |
| 159 | Log lines now (each refusal, each room's summary); PostHog after the deploy                                                           | Analytics now; nothing until launch                                       | The limits get tuned on real numbers; no IPs, device IDs, codes or names in them (the user)                                                                                                |
| 160 | A visit (code check, connection) to a booth with someone in it counts toward its awake time                                           | Only messages                                                             | The review found a check every 12 s kept a room awake for free                                                                                                                             |
| 161 | 60 awake minutes (or an hour's limit past the 8 hours) ends the booth                                                                 | "Come back in N minutes"                                                  | A booth ends at 8 hours: "come back in 22 hours" couldn't be acted on (review)                                                                                                             |
| 162 | A network stopped for made-up bot-check answers still lets a real pass through (made-up ones not counted again)                       | No checks at all from it for 10 min                                       | A campus or phone carrier's real people aren't shut out by one script (review)                                                                                                             |
| 163 | Under the brake, joining a booth someone is already in still works                                                                    | All new code checks stopped                                               | Your partner waiting for you is a date in progress (review; easy to revert)                                                                                                                |
| 164 | 500 code checks per network a day (IPv6 ×4 / ×20)                                                                                     | Wait for the logs                                                         | Closes the last cheap way to use up the day's writes; a couple uses 2–5, and the logs show if real networks reach it (the user)                                                            |
| 165 | Camera off takes back your Ready; Ready can't be pressed with the camera off                                                          | Stop the shoot when it starts without a camera                            | The shoot never runs without you, and nothing is lost (the user)                                                                                                                           |
| 166 | Your camera button is hidden from the countdown until the shoot stops                                                                 | Turning it off stops the shoot                                            | Only Stop ends a shoot; a dying camera still stops it (the user)                                                                                                                           |
| 167 | No way out of Pick for lost photos                                                                                                    | "Shoot again"                                                             | The extra photos are the retakes (the user)                                                                                                                                                |
| 168 | Phones: your mic and camera buttons on your tile past the lobby (top right)                                                           | Your tag opens a menu                                                     | One tap, always visible, the same as on a computer; the menu covered Ready (the user, mockups A and B)                                                                                     |
| 169 | A camera that stops by itself is camera off                                                                                           | Leave it frozen                                                           | Black or frozen photos with no way back otherwise                                                                                                                                          |
| 170 | Back to lobby alone waits 30 s after a dropped connection (not after Leave)                                                           | Right away                                                                | A blip doesn't wipe your partner's photos before they download (the user)                                                                                                                  |
| 171 | The brake's screen offers Enter a code, not Create a new room                                                                         | Both                                                                      | New rooms are refused until 00:00 UTC anyway (the user)                                                                                                                                    |
| 172 | The website on Cloudflare (a static-files Worker), not Vercel                                                                         | Vercel Hobby                                                              | Vercel's free plan pauses the whole site for up to 30 days when an allowance runs out; Cloudflare's static files are free and unlimited, and the server's limits reset daily (the user)    |
| 173 | A static export: one room page reads the code in the browser                                                                          | A server render per visit                                                 | No server per visit to use up; moving hosts later is a few hours                                                                                                                           |
| 174 | Workers Logs keep our lines, not the per-request ones                                                                                 | Everything                                                                | The per-request lines record full addresses, with the device ID                                                                                                                            |
| 175 | A flood limit per address (300 a minute; 60 since #48) and per IPv6 /48 (3,000; 300 since #48)                                        | Only the #40 limits                                                       | Refused at once, in memory, before any counter object; a domain's firewall rule later stops floods before they count                                                                       |
| 176 | `Referrer-Policy: strict-origin`                                                                                                      | `no-referrer`                                                             | Never the room code; the bot check still knows which site it's on (review)                                                                                                                 |
| 177 | Failed bot checks, per-minute checks and rejoins counted in Cloudflare's memory (rate-limit bindings)                                 | Counters in storage                                                       | A refusal then writes nothing and wakes no counter; the stored 10-minute and daily limits stay behind them, exact (#48)                                                                    |
| 178 | Flood limit 60 a minute per address (300 per IPv6 /48)                                                                                | 300 (3,000)                                                               | The day's 100,000 requests is about 70 a minute: one address alone can't use it up; a date is about 6 requests, the busiest real minute about 20 (#48, the user)                           |
| 179 | No per-device stop for failed bot checks                                                                                              | 5 per device, on any network                                              | Made-up device IDs dodged it, and anyone with your device ID could stop you everywhere (#48, the user)                                                                                     |
| 180 | Past 500 code checks a day: a bot check for each                                                                                      | A refusal until tomorrow                                                  | A phone carrier's shared address shouldn't lock everyone out; a script needs a real solve per check (#48, the user)                                                                        |
| 181 | Strangers' checks counted apart from the couple's awake time; 30 an hour per full booth                                               | Charged like the couple's own messages                                    | A stranger with the code could close a date in 20 minutes; never refused while a seat is free, so a partner can always join (#48, the user)                                                |
| 182 | Ready waits for the video and its photo channel; on Pick, missing photos are lost once the link drops                                 | A 20 s timer on Pick                                                      | No shoot starts without a way for the photos to travel; "20 s is way too long" (#48, the user)                                                                                             |
| 183 | A photo counts as sent once the partner confirms it; 4 tries a round in all                                                           | Count every send (reset on reconnect)                                     | Flaky Wi-Fi still delivers; a partner can't make you re-upload in a loop (#48 review)                                                                                                      |
| 184 | The version, small and grey, in the home page's corner (from the top-level package.json)                                              | None; in every page's footer                                              | Bug reports say which version; the booth screens stay clean (#48, the user)                                                                                                                |
| 185 | Stats: PostHog, cookieless (memory only), for everyone, no banner                                                                     | A banner (Europe, Korea…) or asking only some countries                   | Nothing kept on the device means nothing to consent to; a VPN makes "where are you" a guess; "keep it simple" (#52, the user)                                                              |
| 186 | 21 events, each with an allow-list of properties and values, checked twice                                                            | PostHog's automatic capture; replay; heatmaps                             | Each stat is tied to a decision; automatic capture would send names, codes and the room's address; heatmaps wait for a home page worth mapping (#52, the user)                             |
| 187 | A random booth ID links a date's events                                                                                               | The code (hashed); nothing                                                | Says nothing about the code; a funnel per date (#52)                                                                                                                                       |
| 188 | The server's `booth_ended` goes to a second, private project (server secret)                                                          | The same public project                                                   | The booth and partner counts can't be faked (#52, the user)                                                                                                                                |
| 189 | 👍 / 👎 only, at the very bottom of the Done column                                                                                   | A comment box; under the heading                                          | "Most people skip it"; under everything so it never pushes Download away (#52, the user)                                                                                                   |
| 190 | The privacy page: four lines, no contact details, linked only from the home page                                                      | A full policy; a GitHub or email link                                     | "I don't wanna advertise our GitHub"; plain words (#52, the user)                                                                                                                          |
| 191 | One PostHog project in the US region, for the website and the server (replaces 188)                                                   | The EU; a second organization for the server                              | The account is in the US; nothing personal is sent, so the region matters little; one dashboard with everything side by side (the user, 2026-12-14)                                        |
| 192 | Colour Match scored by the room: 100 − 2 × CIEDE2000, one decimal; closer gets the point, a tie a point each                          | Simple RGB distance; scoring in the browser                               | Matches what eyes see; a hacked page can't score itself (#55)                                                                                                                              |
| 193 | The partner's guess sent to nobody until both are in; each person told only their own                                                 | Hide it on screen only                                                    | The page can't show what it never received (#55 P3)                                                                                                                                        |
| 194 | Time's up: the browser locks in what the bars show; a stuck tab gets no answer (0) 1 s later                                          | Wait forever; the room guesses                                            | A round can't hang; honest browsers always answer (#55)                                                                                                                                    |
| 195 | Colour Match state only while you're in it (null elsewhere)                                                                           | Always in the booth                                                       | Keeps every connection's record small (#55)                                                                                                                                                |
| 196 | A round nobody answers gives no points; a match ends after N rounds at most; untouched bars are no answer                             | A point each (part 1)                                                     | A lucky random start can't win; a match can't loop (the owner, #57)                                                                                                                        |
| 197 | Try a game early with PREVIEW_ACTIVITIES (room) and NEXT_PUBLIC_PREVIEW_ACTIVITIES (website), local only                              | A secret URL; a preview deploy                                            | Nothing reachable by anyone else; production can't have it (tested) (#57)                                                                                                                  |
| 198 | Colour Match second on the home page, its own page (Create / Join) with a looping round, no words                                     | Behind the Photobooth's page; a still picture                             | The live ones together; the picture says how to play (the owner, #58)                                                                                                                      |
| 199 | A room made from an activity's page starts on it (your partner joins on it)                                                           | Always the Photobooth                                                     | You came for that game (the owner, #58)                                                                                                                                                    |
| 200 | Leave goes home                                                                                                                       | Back to the page you came from                                            | Simplest; home shows every activity (the owner, #58)                                                                                                                                       |
| 201 | Random in the lobby panel's corner; the panel waits for the roll to land                                                              | A row above; the end of the list; beside Ready                            | No extra row (fits 1280 × 800); nothing gives the result away early (the owner, #58)                                                                                                       |
| 202 | colour_match_done from the host's browser only                                                                                        | Both, mirrored                                                            | One a match in the counts (#58 review)                                                                                                                                                     |
| 203 | Test browsers muted; the test Firefox's sound processing off                                                                          | Leave it                                                                  | It switched the owner's Bluetooth headphones into call mode (#58)                                                                                                                          |
| 204 | Suit Yourself's deck kept by the room; browsers told only the count                                                                   | Send the deck, hide it on screen                                          | A hacked page can't peek at the next card (#59)                                                                                                                                            |
| 205 | Reshuffle only at a turn's start with fewer than 10 left                                                                              | Work out each deck's exact worst case; reshuffle mid-run                  | 10 is the most one run can use (4 + 3 + 3 free passes); simple to explain (the owner, #59)                                                                                                 |
| 206 | 30 s a pick, a random pick at 0; 2 time-outs in a row pause it                                                                        | No timer; a timer as a setting; auto-pick forever                         | Keeps the game moving (the owner); the pause stops an empty room waking every 30 s (#59)                                                                                                   |
| 207 | The 30 s start after each animation's length                                                                                          | Start at once                                                             | Animations never take your time (#59)                                                                                                                                                      |
| 208 | Colour Match: a 0.0 tie gets nobody the point; best of 5 by default                                                                   | A point each; best of 3                                                   | Two complete misses shouldn't score (the owner, after #58)                                                                                                                                 |
| 209 | Suit Yourself's screens carried over from the mockup's own components and CSS, driven by the room's state                             | Redraw them; a new design                                                 | The owner: "to a tee"; two independent fidelity reviews (#61)                                                                                                                              |
| 210 | The screens play each change from the room out in order; several at once jump to the latest                                           | Show only the latest; replay everything                                   | The mockup's animations for each pick; a reload or a slow connection never replays what you missed (#61)                                                                                   |
| 211 | A free pass's 30 s start after 2.9 s                                                                                                  | 2.4 s                                                                     | The mockup's free pass takes 2.82 s on screen (#61)                                                                                                                                        |
| 212 | Suit Yourself live: third on the home page in Word Chain's place; Word Chain leaves the home page and the lobby                       | A fifth card; Word Chain stays Coming soon                                | The owner's pick in the mockup; four cards fit the home page and lobby as they are (#62)                                                                                                   |
| 213 | suit_yourself_done: turns, time-outs and the result only                                                                              | Also shuffles, free passes, a rebuttal                                    | Only what would change a decision (the cost estimate, the 30 s); the owner may revisit (#62)                                                                                               |
| 214 | Dialed In's rules in their own module and booth field, beside Colour Match's                                                          | Share Colour Match's code with a flag                                     | Colour Match stays untouched; each game's state only while you're in it (#63)                                                                                                              |
| 215 | Score by cents: 100 within 10, 0 at an octave                                                                                         | By Hz; 0 at half an octave                                                | Cents are how far apart notes sound; the owner tried both in the mockup (#63)                                                                                                              |
| 216 | Equal scores go to whoever was closer in cents                                                                                        | A point each                                                              | The owner: two 100s aren't a tie if one of you was closer (#63)                                                                                                                            |
| 217 | Notes from the middle 90% of the dial                                                                                                 | The whole dial                                                            | An end of the dial would be a wall for a free 100 (the owner: keep it, #63)                                                                                                                |
| 218 | First to 3 or 5 (at most 5 or 9 rounds)                                                                                               | Best of N; N rounds, every point counts                                   | The owner's pick in the mockup (#63)                                                                                                                                                       |
| 219 | Dialed In's partner voice paused in each browser (the video stays)                                                                    | Muting at the sender; no pause                                            | Neither of you hears the other's guess or hums along, and it needs nothing from the room (#65 P11)                                                                                         |
| 220 | The browser tests get a silent stand-in for the browser's sound                                                                       | Mute flags only                                                           | Safari has no mute flag: the owner heard the notes over Bluetooth headphones (#65)                                                                                                         |
| 221 | Next round is the mockup's own button, the partner's Ready said under it without taking room                                          | The photobooth's Ready box                                                | The owner: no deviations from the mockup; the box was 27 px taller (#65 code review)                                                                                                       |
| 222 | The lobby's rows 44 px (were 48), so five games fit beside the panel                                                                  | Scrolling the list; a smaller panel                                       | The fifth game made the lobby 20 px too tall for a 1280 × 800 laptop, the mockup's too (#65)                                                                                               |
| 223 | Dialed In's score: 100 only on the note, halving every 300 cents off; the lines' bands 100/90/75/55/35/15                             | A straight line to 0 at an octave                                         | Most guesses scored 75–97, so close ones looked alike; no cliff at 0 (the owner, trying it, #65)                                                                                           |
| 224 | Only whole Hz count: the guesses and the note are kept as the Hz shown; equal scores go to fewer Hz off                               | Hundredths of a Hz, ties by cents                                         | Both showed 243 and one got the point (the owner, #65)                                                                                                                                     |
| 225 | How far off beside each guess at the reveal ("+10", "−10", "±0"), in a dark gold                                                      | Nothing; the note's own yellow                                            | You see why you won or lost; quieter than the note (the owner, #65)                                                                                                                        |
| 226 | Dialed In's arrow keys move exactly 1 Hz                                                                                              | A small fixed turn (2–8 Hz)                                               | With 100 only on the note, every Hz must be reachable (#65)                                                                                                                                |
| 227 | The home page: at most 4 tiles a row, as even as they can be (5 is 3 + 2), each row centred                                           | 4 across, the fifth alone                                                 | The mockup, round 4 (the owner); five games now (#66)                                                                                                                                      |
| 228 | Dialed In's page picture scores as the game does                                                                                      | The mockup's numbers (the first, straight-line scoring)                   | The picture shows the game as it plays (#66)                                                                                                                                               |
| 229 | Dialed In's `no_answers`: rounds one of you didn't answer                                                                             | Rounds nobody won (Colour Match's)                                        | Two bad misses win nobody too, but they answered (#66)                                                                                                                                     |
| 230 | Dialed In's knob turns exactly with its arrow while it's moved every frame (dragging; the page's picture tuning); it glides otherwise | The 450 ms glide always                                                   | A glide restarted every frame lags behind, then jumps (the owner, #66)                                                                                                                     |
| 231 | The lobby's tabs always (All, Versus, Co-op), Random at their row's end, from the open tab; cards as wide as the cameras              | Tabs from 7; Random in the panel, from all; cards 1,024 px                | The owner, mockup rounds 9–11 (#67): the kinds of game shown now, room for more games, the cards lined up with the cameras                                                                 |
| 232 | Stacked's piles from a fixed set of 3,000 made and checked ahead of time                                                              | The room makes them live from a seed (the mockup)                         | The room's 10 ms a message can't fit a generator with no upper bound; each pile proven fair by a test (the owner approved, #68)                                                            |
| 233 | Stacked's 60 s lock-in: your browser locks in what it shows; the room's backstop for a stuck tab is 0                                 | The browser sends its count as it changes                                 | Only the browser knows your count; updates would be up to a dozen messages a second while held, for a case a working browser never needs (#68)                                             |
| 234 | Stacked's time is your browser's, checked by the room (0 to what it saw + 1 s, else the room's)                                       | The room's own time                                                       | The network never costs you time (the owner approved, #68); a hacked page can only claim quicker, never under 0                                                                            |
| 235 | Stacked's ties are judged on the tenth of a second shown; a round tie glows both                                                      | Exact ms; only you glow (the mockup)                                      | Ties are what you see; the owner's fix (#68)                                                                                                                                               |
| 236 | Stacked's count stays in the browser until Lock in; only Lock in is sent                                                              | Sending each − and +                                                      | A held + would be a dozen messages a second for nothing the partner may see (#71)                                                                                                          |
| 237 | A tied round's pill shows both dots                                                                                                   | Only your dot (the mockup)                                                | Follows the approved "both glow" for a round tie; for the owner to confirm (#71)                                                                                                           |
| 238 | Stacked's screens time every moment from the room's start, on the room's clock                                                        | Each browser's own timers from when a message arrives                     | Both see the 3-2-1 and the pile at the same moment; a reload lands where the game is (#71)                                                                                                 |
| 239 | The lobby's cameras `calc(100dvh - 31.75rem)` (389 × 292 at 1280 × 800) for six games                                                 | A lower cap on the list                                                   | The mockup shows all six pills whole; the cameras lose 12 px (#67's Changes, #73)                                                                                                          |
| 240 | `stacked_done`'s misses without which way, exactly 10 rounds                                                                          | Signed misses; the counts typed                                           | Enough to tune the levels with the fewest numbers (#73)                                                                                                                                    |
| 241 | Stacked's page picture uses the generator in the browser (the mockup's 5 piles)                                                       | Its piles written out                                                     | The mockup's own code and piles, carried over; never the room's set (#73)                                                                                                                  |
| 242 | Stacked's 3-2-1 starts 0.5 s after both Ready, 0.72 s after both Next                                                                 | At once (the 3 was 1.0 s and 0.67 s on screen)                            | The owner: the 3 a whole second, once the screen before has slid away, as the mockup (#73)                                                                                                 |
| 243 | Each game's whole-game browser tests in Chrome only; one smoke test per game in every browser                                         | Every test in all 4 browsers                                              | The other browsers mostly repeated Chrome's game logic, slowly and flakily; the smoke test still plays each game in each (#75)                                                             |
| 244 | A test-only fast game clock (4×), on only with `E2E_FAST_CLOCK=true` and a loopback address; the test build only on the website       | Shorter settings for tests; faking time in the browser                    | Real rooms and screens, just quicker; two locks production never meets; 8× was too fast for CI's iPhone, 16× broke real moments (#75)                                                      |
| 245 | After "Changing names too quickly", the browser sends your latest name again 1.1 s later, up to 3 times a change                      | A shorter room limit; waiting for your next change                        | The latest name always wins, with the room's 1 s limit unchanged and no endless messages (#75)                                                                                             |
| 246 | Build the site once a shard, not once a run                                                                                           | One build job shared by all shards                                        | Measured: the build is 15–22 s; a separate job would make the run slower (#75)                                                                                                             |
| 247 | Stacked builds its piles live in the room, in slices of a fixed number of checks, one an alarm; the 3,000-pile set only a fallback    | The set only (#68); a pile built whole in one message                     | The owner: "nothing to be repeatable". The clock stands still while code runs, so only counted work is sure to fit 10 ms; a whole pile took up to 719 ms (#74)                             |
| 248 | Each try starts within 3 cubes of its count (a staircase near the target)                                                             | Start anywhere and dent down                                              | Up to a fifth fewer shapes on small piles, the count as even; a Hard game 23 slices on average against 140, the most checks a pile took 40 against 742 (#74, the owner's condition: P12)   |
| 249 | No pile from the room's last 3 games (30 fingerprints, in the connections' records, forgotten when the room closes)                   | Remember forever; per player                                              | The owner; no storage write, nothing about people kept                                                                                                                                     |
| 250 | A room builds at most 1,000 slices an hour, and none while the brake is on                                                            | No cap                                                                    | Nothing a person does can make a room build more; the cost of a game has a ceiling (a Hard game at most 50 alarms)                                                                         |
| 251 | Doodle's drawing goes over its own data-only connection between the browsers; the room only passes its setup messages, only in Doodle | Through the room; on the call's connection (needs the camera)             | The owner: no camera needed. Drawing for hours costs the room nothing (the free plan counts messages)                                                                                      |
| 252 | The host's browser numbers every action; your own wait on top until numbered                                                          | Each browser draws in arrival order; a server orders                      | Both pages always end the same (P7); no server in the loop                                                                                                                                 |
| 253 | A copy of the page on each device (IndexedDB, 8 MB, ≤ 1 write a second), cleared on Leave, room end, and after 8 h                    | Nothing kept; a copy on our servers                                       | The owner (D6): a reload keeps the page; nothing new on our side                                                                                                                           |
| 254 | Doodle's Recent is 9 slots shown from the start, empty ones faint dashed outlines                                                     | Hidden until used, up to 6 (part 1 as first built)                        | The owner couldn't find Recent while trying part 1; the mockup's slots option                                                                                                              |
| 255 | The eraser keeps its own size (starts Medium), with its own sizes pop-over and a small badge                                          | One size shared with the brush                                            | The owner, after trying part 1: rubbing out wants a different size from drawing                                                                                                            |
| 256 | Doodle's fills, cuts, pictures and moves travel as pixels (areas and pictures), worked out once on the maker's screen                 | Each screen works out the fill itself                                     | Both screens identical, pixel for pixel; a partner's fill is only painted, never worked out (it can't freeze your screen)                                                                  |
| 257 | A squeezed area is read by our own small inflate that stops at the real size                                                          | The browser's DecompressionStream; a library                              | It can be stopped part-way, so a bomb costs at most about 2 MB of work; no new package                                                                                                     |
| 258 | Pictures are re-saved (redrawn) before they show or leave, at most 1600 × 1200 and 2 MiB                                              | Send the file as it is                                                    | No hidden data leaves (a photo's place); the size and kind on the wire are ours                                                                                                            |
| 259 | The heavy allowance: 4 MiB at once, then 1 MiB a minute, counted when the action is made; cut off past twice it                       | No separate allowance (the action rate only)                              | A relay, when built, carries every byte; honest use is about 2 MB an hour                                                                                                                  |
| 260 | No Move tool: with Select a drag inside your selection moves it; the selection stays and your tools work inside it                    | A Move tool; a selection that goes with another tool                      | The owner, after trying part 2: "like any other editing software", one tool fewer                                                                                                          |
| 261 | Clear and Paper agreed over the direct channel, refereed by the host and checked by the guest                                         | Through the room, as Finish                                               | Ordered with the strokes, so both pages clear at the same point; the room never sees them (cost 0)                                                                                         |
| 262 | Finish, Keep drawing and Lobby as room Readys naming their screen                                                                     | Over the channel                                                          | They change the room's screen: a reload lands on the right one; about 6 messages a session                                                                                                 |
| 263 | `doodle_done` from the host only, counts and the paper                                                                                | Both browsers; the drawing's colours                                      | One per last look; nothing about what was drawn (#52)                                                                                                                                      |
| 264 | A quiet seat heard from again re-checks both-Ready with the Readys the room holds                                                     | A timer; ask both to press again                                          | No alarm or new message; only what both agreed to counts (#84 M2)                                                                                                                          |
| 265 | Games' settings and local time paced and resent after the room's 250 ms gap, the latest only                                          | A shorter room gap; drop them                                             | Two quick clicks lost the second; same as picks and layouts since #75                                                                                                                      |
| 266 | A call stuck at 720p raises its cap to 6 Mbit/s for 3 s, at most 3 times a call, so Chrome measures again                             | Lower the 4.5 Mbit/s step-up; leave it                                    | Chrome's estimate settles once and stays; a lower step-up only makes it rarer (the owner, #84)                                                                                             |
| 267 | No retries (one that failed the run first), and a 7-day quarantine enforced by a unit test                                            | Two retries; no quarantine                                                | A flake is a bug to fix, never hidden (#84)                                                                                                                                                |
| 268 | Browser shards balanced by measured time, from a checked-in file                                                                      | Playwright's count-based shards                                           | One machine got 6 minutes and another 2 (#84)                                                                                                                                              |
| 269 | The iPhone lane at the iPhone's size: smoke and @phone tests                                                                          | Laptop-size tests on the iPhone engine                                    | At a laptop's size it was Safari again (#84)                                                                                                                                               |
| 270 | A test-only 2-round Stacked game for the smoke test, only on the fast clock and the tests' build                                      | Ten rounds in every browser; a shorter real setting                       | Stacked has no shorter real setting; the smoke still checks every moment, rounds 3–10 are the same code (#85 P15)                                                                          |
| 271 | Two speeds: the fast lane on every push, the browser tests from "ready", required by a status a gate job sets                         | Every browser on every push; a label to ask for them                      | Most pushes are drafts; a skipped job counts as passing, so only a status is a safe gate (#85)                                                                                             |
| 272 | Docs- or version-only PRs into `main` skip the browser tests, judged on the whole diff by an allowlist                                | Path filters; trusting the branch name                                    | A filtered-out run leaves required checks waiting; a name proves nothing (#85)                                                                                                             |
| 273 | The turbo cache in GitHub's Actions cache, every outside read a listed input; never on `main` or nightly                              | No cache; a remote cache service                                          | Free and scoped per PR; a wrong replay is caught on `main` (#85)                                                                                                                           |
| 274 | Server-decided browser tests in Chrome only; everything again every night                                                             | Every test in every browser                                               | They test the room, not the engine; the nightly catches what a skip missed (#85)                                                                                                           |
| 275 | The bucket compares as stored or premultiplied; the wand also takes opacity 1–2 dust next to its area                                 | Opacity under N counts as empty; a 4th ring of soft edge                  | The same rule the soft edge uses, no new number, opaque colours unchanged; a fill over a line stays its width (#91)                                                                        |
