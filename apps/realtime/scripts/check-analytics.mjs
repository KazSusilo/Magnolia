/* global process, fetch, console */
// #44 P7: checks the brake's analytics query (apps/realtime/src/brake.ts) against your real Cloudflare account.
// Cloudflare's docs don't list every field the brake reads, so this asks the API itself which fields exist, then
// runs the brake's query for today and prints the figures. Run it at the deploy (see docs/DEPLOY.md):
//
//   node apps/realtime/scripts/check-analytics.mjs
//
// It asks for your account ID and the read-only analytics token (typed, not shown, never saved or sent anywhere
// but Cloudflare's API).
import { createInterface } from "node:readline";

const API = "https://api.cloudflare.com/client/v4/graphql";
const DATASETS = {
  workersInvocationsAdaptive: ["requests"],
  durableObjectsInvocationsAdaptiveGroups: ["requests"],
  durableObjectsPeriodicGroups: ["activeTime", "rowsWritten"],
};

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

/** The fields of a type, by name (introspection). */
async function fieldsOf(token, type) {
  const data = await graphql(
    token,
    `{ __type(name: ${JSON.stringify(type)}) { fields { name type { name ofType { name } } } } }`,
  );
  return data.__type?.fields ?? [];
}

const account = await ask("Cloudflare account ID: ");
const token = await ask("Read-only analytics token (not shown): ", true);

// 1. Which datasets exist on an account, and the fields in each one's `sum`.
const accountFields = await fieldsOf(token, "account");
let ok = true;
for (const [dataset, wanted] of Object.entries(DATASETS)) {
  const field = accountFields.find((f) => f.name === dataset);
  if (!field) {
    console.log(`✗ ${dataset}: not on this account's API`);
    ok = false;
    continue;
  }
  const groupType = field.type.ofType?.name ?? field.type.name;
  const sumField = (await fieldsOf(token, groupType)).find((f) => f.name === "sum");
  const sumType = sumField?.type.ofType?.name ?? sumField?.type.name;
  const sums = sumType ? (await fieldsOf(token, sumType)).map((f) => f.name) : [];
  for (const name of wanted) {
    const has = sums.includes(name);
    ok &&= has;
    console.log(
      `${has ? "✓" : "✗"} ${dataset}.sum.${name}${has ? "" : `  (has: ${sums.join(", ")})`}`,
    );
  }
}

// 2. The brake's own query, for today (UTC).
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
