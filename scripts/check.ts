// The echo checker, pointed at Sentry. It uses the Sentry command line tool you
// are already signed in to, only reads, and sends nothing anywhere else.
// The web page serves this same script as one file, check.mjs, for `node check.mjs`.
//
//   npm run check -- my-org/my-project                      the last 24 hours, up to 100 runs
//   npm run check -- my-org/my-project --period 1h --query 'release:shop@2.1'
//   npm run check -- my-org/my-project/<trace id>           one trace
//   npm run check -- trace.json another.json                files saved with `sentry trace view --json --spans all`
//
// Options: --save <folder>   keep the downloaded traces there

import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { promisify } from "node:util";
import { checkSpans, readTrace, type CheckedCall, type Span } from "../src/check/echo";

const run = promisify(execFile);
const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const period = option("period") ?? "24h";
const query = option("query");
const save = option("save");
const limit = Number(option("limit") ?? 100);
/** Downloads at the same moment. */
const LANES = 10;

async function sentry(...params: string[]): Promise<unknown> {
  try {
    const { stdout } = await run("sentry", [...params, "--json"], { maxBuffer: 200 * 1024 * 1024 });
    return JSON.parse(stdout);
  } catch (err) {
    const { code, stderr } = err as { code?: string; stderr?: string };
    if (code === "ENOENT") throw new Error("This needs Sentry's command line tool. Install it with: npm install -g sentry\nThen sign in with: sentry auth login");
    throw new Error(stderr?.trim() || String(err));
  }
}

async function download(project: string, trace: string): Promise<Span[]> {
  const file = save && `${save}/${trace}.json`;
  if (file && existsSync(file)) return readTrace(JSON.parse(readFileSync(file, "utf8")));
  const json = await sentry("trace", "view", `${project}/${trace}`, "--spans", "all");
  const spans = readTrace(json);
  if (file) writeFileSync(file, JSON.stringify(json));
  return spans;
}

async function load(): Promise<Span[][]> {
  if (!args.length) throw new Error("Give a Sentry project (my-org/my-project), one trace (my-org/my-project/trace-id) or saved files (trace.json)");
  if (args.every((a) => a.endsWith(".json"))) return args.map((f) => readTrace(JSON.parse(readFileSync(f, "utf8"))));
  const [org, name, trace] = args[0].split("/");
  if (!org || !name) throw new Error(`${args[0]} is not org/project`);
  const project = `${org}/${name}`;
  if (save) mkdirSync(save, { recursive: true });
  let traces = trace ? [trace] : [];
  if (!trace) {
    const search = ["span.op:gen_ai.invoke_agent", query].filter(Boolean).join(" ");
    // One row per trace, in a fixed order. Sentry hands results out in pages, and pages
    // of an unsorted list overlap: some traces come twice and others never.
    const found = (await sentry("explore", project, "--dataset", "spans", "--field", "trace", "--field", "count()", "--sort", "trace", "--query", search, "--period", period, "--limit", String(limit), "--fresh")) as { data: { trace: string }[]; hasMore?: boolean };
    traces = [...new Set(found.data.map((r) => r.trace))];
    if (!traces.length) throw new Error(`No agent runs in ${project} in the last ${period}`);
    if (found.hasMore) console.log(`There are more than ${limit} traces. Only ${traces.length} are checked; raise --limit to check more.\n`);
  }
  const loaded: Span[][] = [];
  await Promise.all(
    Array.from({ length: LANES }, async () => {
      for (let t = traces.shift(); t; t = traces.shift()) loaded.push(await download(project, t));
    }),
  );
  return loaded;
}

const LABELS: [CheckedCall["verdict"], string][] = [
  ["echo", "only copied what your own tool returned"],
  ["repeat", "came after a tool that said nothing new"],
  ["maybe", "copied or quoted nothing: look at it yourself"],
  ["needed", "needed"],
  ["again", "asked again with no tool in between"],
  ["stopped", "one of two tries of the same call, the other answered first"],
  ["failed", "broke off before it said anything"],
  ["first", "first call of a run"],
  ["no text", "no messages in the trace, cannot tell"],
];

async function main() {
  const reports = (await load()).map(checkSpans);
  const calls = reports.flatMap((r) => r.calls);
  const sum = (list: CheckedCall[], of: (c: CheckedCall) => number) => list.reduce((total, c) => total + of(c), 0);
  const waited = reports.reduce((total, r) => total + r.runSeconds, 0);

  const count = (n: number, thing: string) => `${n} ${thing}${n === 1 ? "" : "s"}`;
  console.log(`${count(reports.length, "trace")}, ${count(calls.length, "model call")}, ${waited.toFixed(waited < 100 ? 1 : 0)} seconds of waiting\n`);
  for (const [verdict, label] of LABELS) {
    const mine = calls.filter((c) => c.verdict === verdict);
    if (!mine.length) continue;
    const seconds = sum(mine, (c) => c.seconds);
    const cost = sum(mine, (c) => c.cost ?? 0);
    const share = ((100 * seconds) / waited).toFixed(0);
    console.log(`${verdict.padEnd(8)} ${String(mine.length).padStart(4)} ${mine.length === 1 ? "call " : "calls"}  ${seconds.toFixed(1).padStart(7)} s  ${share.padStart(3)}% of the wait  $${cost.toFixed(4)}  ${label}`);
  }

  const worst = calls.filter((c) => ["echo", "repeat", "maybe"].includes(c.verdict)).sort((a, b) => b.seconds - a.seconds);
  for (const c of worst.slice(0, 12)) {
    console.log(`\n${c.verdict}: ${c.seconds.toFixed(1)} s after ${c.tools.join(", ")} (span ${c.id})`);
    console.log(`  ${c.why}`);
    console.log(`  reply: ${c.reply.replace(/\s+/g, " ").slice(0, 160)}`);
  }
  if (worst.length > 12) console.log(`\n...and ${worst.length - 12} more`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
