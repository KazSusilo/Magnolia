# #25: Back to the room: Go again or back to the lobby; room links; "room" everywhere; photos only for your partner

**Status:** Approved · **PR:** #25 · **Version:** 0.2.2 · **Tag:** `progress/25-back-to-room`

## Goal

Since #20 a room starts in the lobby, but once you're in the Photobooth there's no way back: Go again only starts
another round. This PR adds **Back to lobby** next to Go again, so after a photobooth round you can return to the
lobby together (to change your names or colours, or, later, pick another activity). It also finishes the move
from "booth" to "room": the links become `/room/CODE` (old links still work), and the words on the Photobooth
page and the end screens say room. And it closes a privacy gap written down in #19: if someone new takes your
partner's seat mid-round, your browser no longer sends them this round's photos.

## Sketches

**1. The Done screen, after you've downloaded.** Today: Download, then Go again. After: Back to lobby on the left,
Go again on the right; each needs both of you, and says who's waiting.

```
TODAY                                              AFTER
 ┌─────────────────────┐                            ┌─────────────────────┐
 │      [ Download ]   │                            │      [ Download ]   │
 │                     │                            │                     │
 │     [ Go again ]    │                            │ [ Back to lobby ] [ Go again ] │
 │  "Waiting for Sam…" │                            │  "Waiting for Sam…" / "Sam wants to go back to the lobby" │
 └─────────────────────┘                            └─────────────────────┘
```

**2. The links.** Copy link gives `https://…/room/HEPEQS` (was `/photobooth/HEPEQS`). An old `/photobooth/HEPEQS`
link takes you to `/room/HEPEQS`.

**3. The Photobooth page** (the one with Create and Join): the words say room.

```
TODAY                               AFTER
 [ Create a booth ]                  [ Create a room ]
 [ Join a booth ]                    [ Join a room ]
 Booth code: ______                  Room code: ______
 "You were just in booth ABC-DEF"    "You were just in room ABC-DEF"
```

## Promises

**Back to lobby**

- **P1. Two choices on the Done screen:** once you've downloaded (or straight away if a photo was lost, as for Go
  again since #19), **Back to lobby** on the left and **Go again** on the right.
- **P2. Back to lobby needs both of you,** like Go again: you press it, it says "Waiting for Sam…"; your partner
  sees "Sam wants to go back to the lobby"; when both have pressed it you're both in the lobby. Press again to take
  it back. Pressing Go again after your partner chose Back to lobby (or the other way round) doesn't count as
  agreeing: one choice clears the other (the room keeps it straight, as with every Ready).
  - Boundary: a partner who has left or gone silent doesn't count (as on every step).
- **P3. Alone on the Done screen** (your partner left): Back to lobby works on your own (the lobby is where you wait
  for them anyway); Go again still waits for them (it starts a shoot that needs both).
- **P4. Back in the lobby:** the activity, your colours and names as they were; the round's photos are cleared
  from your browser (as Go again does since #19, "Download first"); nobody is Ready.
  - Attack: a Back to lobby from anywhere but the Done screen is refused by the room.

**Room links**

- **P5. `/room/CODE`:** the room's page moves to `/room/CODE`; Copy link, the Rejoin card and every link to a room
  use it.
- **P6. Old links still work:** `/photobooth/CODE` sends you to `/room/CODE` (the code checked the same way; a
  malformed code still gets the "not a room code" page, not a redirect anywhere else).

**"Room" everywhere**

- **P7. The words:** every place "booth" means the room says room: the Photobooth page's Create and Join pop-ups
  ("Create a room", "Join a room", "Room code"), the Rejoin card, the end screens ("No room here", "This room has
  ended", "You left the room", "Create a new room"…), and the error lines ("No room with that code…"). The
  activity is still the **Photobooth** (its name), and its own steps keep their names.
- **P8. The tab title** stays generic and never shows the code (#12 P6): "Room · Magnolia".

**Photos only for your partner**

- **P9. A new person in your partner's seat doesn't get this round's photos:** if someone else takes your partner's
  seat (the room says so: "Someone new took your partner's seat"), your browser sends them none of this round's
  photos, even if you turn your camera on again for them. Your partner coming back on their own device (their
  seat key) still gets them, as today. A new round (Go again) is a new start: photos taken with the new person are
  theirs to share.

**Cost**

- **P10. Cheap:** Back to lobby is one small message each (a Ready); the redirect is one tiny server answer; no
  storage writes, no timers.

## Not in scope

- A second activity (the lobby still has only the Photobooth).
- Back to the lobby from earlier steps (Layout, Pick…): see Decisions.
- The photo quality follow-up (1080p camera, card sizes), the shadcn refresh, dark theme, polish, screenshot
  tests, the relay, deploy.

## Decisions

| Question                                             | Answer (and who decided)                                                                                                                      |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Back to lobby: both of you, or either?               | Both, like Go again: going back clears the round's photos, so one press could cost your partner a card they haven't downloaded yet (the user) |
| Where the buttons go                                 | Back to lobby on the left, Go again on the right (the user)                                                                                   |
| Back to lobby alone (your partner left)              | Allowed (Go again still waits) (the user)                                                                                                     |
| Back to the lobby from Layout too (before shooting)? | Not now (Back on Layout would be easy to hit by mistake; ask again with the polish pass) (the user)                                           |
| "Create a room", "Join a room"                       | Yes (the user)                                                                                                                                |
| The Photobooth page's address (`/photobooth`)        | Keep it (it's the Photobooth's page; only the room moves to `/room/CODE`) (the user)                                                          |
| Old `/photobooth/CODE` links                         | A permanent redirect to `/room/CODE`, kept indefinitely (links already shared keep working) (the user)                                        |

## Cost and abuse (the 5 questions)

- **Cost:** Back to lobby is a Ready (1/20 of a request); the redirect is answered by the website (no realtime
  server, no storage). Nothing new can bill.
- **Finding things:** the redirect leaks nothing: it only rewrites the address, with the same code check.
- **Bothering the partner:** they can't pull you back to the lobby without you pressing it too.
- **Growth:** nothing grows.
- **Many at once:** both pressing different choices at the same instant: the room keeps one; neither moves until
  both agree.

## Test plan

| Promise | Tests                                                                                                                                                                                                                       |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1–P4   | realtime (Back to lobby needs both; one choice clears the other; alone; refused off the Done screen; lands in the lobby with colours and names); `RoomView.style.test.tsx` (the two buttons, the lines, the photos cleared) |
| P5–P6   | `RoomView.test.tsx` (Copy link's URL); e2e (an old link lands on `/room/CODE`; a malformed one doesn't redirect)                                                                                                            |
| P7–P8   | `BoothDialogs.test.tsx`, `RejoinCard.test.tsx`, `RoomView.test.tsx` (the words), e2e (the tab title)                                                                                                                        |
| P9      | `photoExchange.test.ts`, `RoomView.pick.test.tsx` (after a takeover, nothing of this round is sent; your partner back with their key still gets them)                                                                       |
| P10     | realtime (no storage writes)                                                                                                                                                                                                |

## Changes

- 2026-12-07: drafted.
- 2026-12-07 (the user): Back to lobby on the left, Go again on the right; the button says "Back to lobby"; Create
  a room and Join a room approved.
- 2026-12-07 (the user): approved as it stands (Back to lobby needs both of you).
