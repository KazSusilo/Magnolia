import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// The tests run their own website and realtime server on separate ports, so they never mix with `pnpm dev`.
const PORT = 3100;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const REALTIME_PORT = 8788;
const REALTIME_URL = `http://127.0.0.1:${REALTIME_PORT}`;
/** The local stand-in for Cloudflare's Turnstile script (e2e/fake-turnstile-server.mjs). */
const FAKE_TURNSTILE_PORT = 3199;
const FAKE_TURNSTILE_URL = `http://127.0.0.1:${FAKE_TURNSTILE_PORT}`;
/** #80: the STUN stand-in for Doodle in the test build (e2e/fake-stun-server.mjs): UDP, and TCP for its health. */
const FAKE_STUN_PORT = 3479;

/** Public test-only settings for the website build (Cloudflare's always-pass Turnstile test key). */
const webEnv = {
  NEXT_PUBLIC_REALTIME_URL: REALTIME_URL,
  NEXT_PUBLIC_TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  // The human check comes from the local stand-in, not challenges.cloudflare.com (see the server file for why).
  NEXT_PUBLIC_TURNSTILE_SCRIPT_URL: `${FAKE_TURNSTILE_URL}/turnstile.js`,
  // #52: stats on, sent to the local stand-in (never to PostHog), with a pretend project key.
  NEXT_PUBLIC_POSTHOG_KEY: "phc_e2e_not_a_real_key",
  NEXT_PUBLIC_POSTHOG_HOST: FAKE_TURNSTILE_URL,
  NEXT_TELEMETRY_DISABLED: "1",
  MAGNOLIA_E2E: "1",
  // No preview switch here, whatever .env.local says (#71; #83: Doodle is live, so no preview copy either).
  NEXT_PUBLIC_PREVIEW_ACTIVITIES: "",
  // #75 P3: this build follows a fast room's game clock (a real build never does, and refuses this: buildChecks.ts).
  NEXT_PUBLIC_FAST_CLOCK: "true",
  // #80: Doodle's test-only connection signal and local STUN (e2e.ts), so WebKit connects through the stand-in; a
  // real build refuses both (buildChecks.ts). (#83: moved here from the preview copy, which is gone.)
  NEXT_PUBLIC_E2E_SIGNALS: "1",
  NEXT_PUBLIC_E2E_STUN_URL: `stun:127.0.0.1:${FAKE_STUN_PORT}`,
};

/**
 * The realtime server for tests: fresh state every run, local-only (127.0.0.1), Cloudflare's always-pass
 * Turnstile TEST secret, and LOCAL_DEV_IP_LIMITS_PER_DEVICE so every test browser (all on 127.0.0.1)
 * counts as its own network. These are throwaway test values, not secrets.
 */
const realtimeCommand = [
  "rm -rf .wrangler/e2e &&",
  `pnpm exec wrangler dev --ip 127.0.0.1 --port ${REALTIME_PORT}`,
  "--persist-to .wrangler/e2e --show-interactive-dev-session=false",
  `--var ALLOWED_ORIGINS:${BASE_URL}`,
  "--var IP_HASH_SALT:e2e-not-secret",
  "--var TURNSTILE_SECRET_KEY:1x0000000000000000000000000000000AA",
  "--var LOCAL_DEV_IP_LIMITS_PER_DEVICE:true",
  // (#71: the room's preview switch off, whatever a local .dev.vars says.)
  "--var PREVIEW_ACTIVITIES:",
  // #75 P3, P4: a test may ask for a fast game clock (honoured only here: this setting, on 127.0.0.1; see clock.ts).
  "--var E2E_FAST_CLOCK:true",
  // The human check is verified by the local stand-in, not Cloudflare over the internet (#17; loopback only).
  `--var TURNSTILE_VERIFY_URL:${FAKE_TURNSTILE_URL}/siteverify`,
].join(" ");

const chrome = {
  ...devices["Desktop Chrome"],
  permissions: ["camera", "microphone"],
  launchOptions: {
    // (fps=30: a real camera's rate; the fake one defaults to 20, which #27's "smooth video first" rule treats as too
    // choppy for 1080p.)
    // (#58 P17: and nothing out loud through the computer's speakers or headphones.)
    args: [
      "--use-fake-ui-for-media-stream",
      "--use-fake-device-for-media-stream=fps=30",
      "--mute-audio",
    ],
  },
};
const firefox = {
  ...devices["Desktop Firefox"],
  launchOptions: {
    firefoxUserPrefs: {
      "media.navigator.streams.fake": true,
      "media.navigator.permission.disabled": true,
      // The mic counts as already allowed (as if you had allowed it in the settings), so the sound tests have sound.
      "permissions.default.microphone": 1,
      "permissions.default.camera": 1,
      // #58 P17: no echo cancellation, noise or volume processing: on a Mac they open the real default mic behind
      // the fake one (Bluetooth headphones drop into call mode). Older and newer names of each.
      "media.getusermedia.aec_enabled": false,
      "media.getusermedia.noise_enabled": false,
      "media.getusermedia.agc_enabled": false,
      "media.getusermedia.audio.processing.aec.enabled": false,
      "media.getusermedia.audio.processing.noise.enabled": false,
      "media.getusermedia.audio.processing.agc.enabled": false,
      "media.getusermedia.audio.processing.agc2.forced": false,
      "media.getusermedia.audio.processing.platform.enabled": false,
      "media.cubeb.input_voice_processing": false,
      "media.getusermedia.microphone.voice_stream_priming.enabled": false,
      // …and nothing out loud.
      "media.volume_scale": "0.0",
    },
  },
};

/**
 * Tests tagged @media use the fake camera and mic with two people (two browsers each) and measure real sound.
 * Sound processing is sensitive to a busy computer: run four at once next to the other browsers and some miss
 * their sound (found on an overloaded laptop; alone, one at a time, they always passed). So they get their own
 * lane: one at a time per browser (#84: no retries, as everything else).
 */
const MEDIA = /@media/;
/** #30 P21: the screenshot comparisons (e2e/look.spec.ts): their own lane, Chrome only, Linux reference pictures. */
const LOOK = /@look/;
const NOT_MEDIA_OR_LOOK = /@media|@look/;
/**
 * #75 P1: the games' long tests (whole matches, reloads, time's up, every screen size), tagged @game, run in Chrome
 * only; each game's one @smoke test (start, a round, who won) runs in every browser. (e2e/lanes75.test.ts checks it.)
 */
/**
 * #84 P9: and tests that run in Chrome only (@chrome): Random's "can land on it" rolls, where Random lands being the
 * room's decision (tested in the room's own tests); the roll's display is checked in every browser. (lanes75.test.ts.)
 */
const NOT_MEDIA_LOOK_GAME_OR_CHROME = /@media|@look|@game|@chrome/;

const E2E_DIR = fileURLToPath(new URL("./e2e/", import.meta.url));
/**
 * #84 P10: the laptop-size test files (`test.use(laptopSize)`, e2e/fixtures.ts). On the iPhone lane they were Safari at
 * a laptop's size again, so there only their @smoke and @phone tests run, at the phone's own size.
 */
export const LAPTOP_FILES = readdirSync(E2E_DIR)
  .filter((f) => f.endsWith(".spec.ts"))
  .filter((f) => /^test\.use\(laptopSize\);/m.test(readFileSync(E2E_DIR + f, "utf8")))
  .sort();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** (Playwright matches this against the file, the titles and the tags.) */
const LAPTOP_NOT_PHONE = new RegExp(
  `^(?=(?:.*[\\s/])?(?:${LAPTOP_FILES.map(escape).join("|")})(?:\\s|$))(?!.*@smoke\\b)(?!.*@phone\\b)`,
);

/**
 * End-to-end tests run real browsers against the app: Chrome, Firefox, Safari (WebKit) and an iPhone-sized
 * Safari. Each browser gets a fake camera/mic where it supports one, so video tests can run without real
 * hardware. One command runs everything: `pnpm test:e2e`.
 *
 * Run one browser locally with e.g. `pnpm test:e2e --project=webkit` (its media lane: `--project=chromium-media`).
 */
export default defineConfig({
  testDir: "./e2e",
  // Creates one throwaway booth first, so the first test isn't timed against servers still starting up.
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  // #84 step 3: 3 at a time on a CI machine (4 cores; Playwright's own default is 2), so 6 machines carry the browser
  // lanes and the camera lane gets a third; the camera lane stays one at a time per browser (its projects say so).
  workers: process.env.CI ? 3 : undefined,
  forbidOnly: !!process.env.CI,
  // #84 P3: no retries, on CI or the laptop: a flake is a bug to fix, never hidden. (After step 1 it was one retry
  // that failed the run; with every flake fixed it went to none, and the PR's last three runs passed so. If a retry
  // is ever added back, failOnFlakyTests still turns a test that needed it red.)
  retries: 0,
  failOnFlakyTests: !!process.env.CI,
  // The look (#30 P21): a tiny difference (anti-aliasing) is fine; anything you would notice is not.
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  // (#84 P9: on CI each test's time too, for e2e/durations.json: `pnpm --filter @magnolia/web e2e:durations <run id>`.)
  reporter: process.env.CI
    ? [
        ["github"],
        ["html", { open: "never" }],
        ["json", { outputFile: "playwright-report-json/results.json" }],
      ]
    : "list",
  use: {
    baseURL: BASE_URL,
    // #84: a failing test's trace, kept.
    trace: "retain-on-failure",
  },
  projects: [
    { name: "chromium", grepInvert: NOT_MEDIA_OR_LOOK, use: chrome },
    { name: "firefox", grepInvert: NOT_MEDIA_LOOK_GAME_OR_CHROME, use: firefox },
    {
      name: "webkit",
      grepInvert: NOT_MEDIA_LOOK_GAME_OR_CHROME,
      use: { ...devices["Desktop Safari"] },
      // (#84 step 3, the owner: Safari at most two at a time on a CI machine. With three, the machine ran out of
      // processor: its clicks waited 1 to 4.5 s for the page to be still and two-person tests went past their 30 s.
      // The cause, not a longer timeout.)
      workers: process.env.CI ? 2 : undefined,
    },
    {
      name: "iphone",
      grepInvert: [NOT_MEDIA_LOOK_GAME_OR_CHROME, LAPTOP_NOT_PHONE],
      use: { ...devices["iPhone 15"] },
      workers: process.env.CI ? 2 : undefined, // (#84 step 3: as the webkit project's, above)
    },
    // The look (see LOOK above): one at a time, so nothing else competes for the screen.
    { name: "look", grep: LOOK, use: chrome, workers: 1 },
    // The media lanes (see MEDIA above). Safari has no fake camera, so it has none yet.
    {
      name: "chromium-media",
      grep: MEDIA,
      use: chrome,
      workers: 1,
    },
    {
      name: "firefox-media",
      grep: MEDIA,
      use: firefox,
      workers: 1,
    },
  ],
  webServer: [
    {
      // #80: Doodle in the test build connects through this, never the internet (see the file for why). 127.0.0.1 only.
      command: `node e2e/fake-stun-server.mjs`,
      env: { FAKE_STUN_PORT: String(FAKE_STUN_PORT) },
      url: `http://127.0.0.1:${FAKE_STUN_PORT}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: `node e2e/fake-turnstile-server.mjs`,
      env: { FAKE_TURNSTILE_PORT: String(FAKE_TURNSTILE_PORT) },
      url: `${FAKE_TURNSTILE_URL}/health`,
      reuseExistingServer: false,
      timeout: 30_000,
    },
    {
      command: realtimeCommand,
      cwd: "../realtime",
      url: `${REALTIME_URL}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // The production build, locally as on CI (#16), served the way the real site is (#44): the static files in
      // out/, through Cloudflare's own local server (wrangler dev), with the real site's address rules (_redirects)
      // and security headers (_headers). (The dev server built each page the first time it was opened, over a
      // minute on a busy laptop: every mass Safari failure happened on it.)
      command: `pnpm exec next build && pnpm exec wrangler dev --config wrangler.jsonc --assets .next-e2e --ip 127.0.0.1 --port ${PORT}`,
      url: BASE_URL,
      env: webEnv,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
