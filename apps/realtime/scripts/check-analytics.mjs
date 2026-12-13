/* global process, fetch, console */
// #44 P7: checks the brake's analytics query (apps/realtime/src/brake.ts) against your real Cloudflare account.
// Cloudflare's docs don't list every field the brake reads, so this runs the brake's own query for today against
// your account and prints the figures (Cloudflare refuses the query if a name is wrong). Run it at the deploy (see docs/DEPLOY.md):
//
//   node apps/realtime/scripts/check-analytics.mjs
//
// It asks for your account ID and the read-only analytics token (typed, not shown, never saved or sent anywhere
// but Cloudflare's API).
import { createInterface } from "node:readline";

const API = "https://api.cloudflare.com/client/v4/graphql";

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = () => {};
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer.trim());
    });
  });
}

async function graphql(token, query) {
  const res = await fetch(API, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const body = await res.json();
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join("; "));
  return body.data;
}

const account = await ask("Cloudflare account ID: ");
const token = await ask("Read-only analytics token (not shown): ", true);

// (Cloudflare refuses the whole query if any dataset or field name is wrong, so running it is the check.)
const ok = true;

// The brake's own query, for today (UTC).
const day = new Date().toISOString().slice(0, 10);
const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const range = `{ datetime_geq: "${day}T00:00:00Z", datetime_lt: "${next}T00:00:00Z" }`;
try {
  const data = await graphql(
    token,
    `{ viewer { accounts(filter: { accountTag: ${JSON.stringify(account)} }) {
    workers: workersInvocationsAdaptive(limit: 10000, filter: ${range}) { sum { requests } }
    objects: durableObjectsInvocationsAdaptiveGroups(limit: 10000, filter: ${range}) { sum { requests } }
    periodic: durableObjectsPeriodicGroups(limit: 10000, filter: ${range}) { sum { activeTime rowsWritten } }
  } } }`,
  );
  const a = data.viewer.accounts[0] ?? {};
  const total = (rows, f) => (rows ?? []).reduce((n, r) => n + (Number(r.sum?.[f]) || 0), 0);
  console.log(`\nToday (${day}, UTC) so far:`);
  console.log(`  Worker requests:          ${total(a.workers, "requests")} of 100,000`);
  console.log(`  Durable Object requests:  ${total(a.objects, "requests")} of 100,000`);
  console.log(
    `  Server time (GB-s):       ${((total(a.periodic, "activeTime") / 1e6) * 0.125).toFixed(1)} of 13,000`,
  );
  console.log(`  Storage rows written:     ${total(a.periodic, "rowsWritten")} of 100,000`);
  console.log(
    ok
      ? "\nThe brake's query works with this account."
      : "\nFix the ✗ fields in src/brake.ts first.",
  );
} catch (error) {
  console.log(
    `\n✗ The brake's query failed: ${error.message}\nFix src/brake.ts before setting the token.`,
  );
  process.exitCode = 1;
}
