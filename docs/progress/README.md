# Progress screenshots

A visual history of Magnolia, one folder per pull request: `<PR number>-<short name>/`, with desktop
and phone screenshots of what that PR added. Handy for build-in-public content: the "before" of any
change is right here, no need to check out old code.

Every merged PR also gets a git tag, `progress/<PR number>-<short name>`, pointing at its commit on
`main`. To run the site exactly as it was at that point:

```bash
git fetch --tags
git switch --detach progress/06-photobooth-lobby
pnpm install && pnpm dev
git switch main   # back to the latest
```

| PR  | What                                                      | Folder                                      |
| --- | --------------------------------------------------------- | ------------------------------------------- |
| #6  | Photobooth lobby: Create/Join pop-ups, room page          | [06-photobooth-lobby](06-photobooth-lobby/) |
| #11 | Realtime rooms on the server (no UI change)               | none (see DEVLOG entry 9)                   |
| #12 | The website joins real rooms                              | [12-web-rooms](12-web-rooms/)               |
| #13 | Live video call                                           | [13-video-call](13-video-call/)             |
| #14 | Choosing the layout, and Swap sides                       | [14-booth-layout](14-booth-layout/)         |
| #15 | Your name on your tag; Refresh room removed               | [15-booth-polish](15-booth-polish/)         |
| #17 | The Shoot step                                            | [17-shoot](17-shoot/)                       |
| #18 | Pick: photos sent to your partner, then chosen            | [18-pick](18-pick/)                         |
| #19 | Style (3 frames), Done, and the downloaded cards          | [19-style](19-style/)                       |
| #40 | Server limits: the two new messages                       | [40-server-limits](40-server-limits/)       |
| #42 | Camera off and Ready, phone buttons, the shoot            | [42-couple-hardening](42-couple-hardening/) |
| #48 | The version on the home page, Ready waiting for the video | [48-prelaunch-fixes](48-prelaunch-fixes/)   |

The full story, including work with no screenshots (design, security, testing), is in [`../DEVLOG.md`](../DEVLOG.md).

Earlier milestones are version tags: `v0.0.0` (project skeleton) and `v0.1.0` (home page).
