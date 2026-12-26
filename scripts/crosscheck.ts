// Do the three records agree? The caller's clock, the server's log and Sentry
// were kept apart during the runs. This lines them up, answer by answer.
//
//   npm run crosscheck -- <folder with downloaded traces> runs/compare-... runs/extra-...
//
// Download the traces first:
//   npm run check -- <org>/<project> --query 'environment:compare' --limit 1000 --save .traces

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { checkSpans, readTrace, type Span } from "../src/check/echo";
import { percentile, type CallerRow, type TurnRow } from "../src/report/score";

const [traceDir, ...runDirs] = process.argv.slice(2);
if (!traceDir || !runDirs.length) throw new Error("Give the folder with the traces, then at least one folder from runs/");

const rows = (file: string) => readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
const turns: TurnRow[] = [];
const caller: CallerRow[] = [];
for (const dir of runDirs) {
  caller.push(...(rows(`${dir}/caller.jsonl`).filter((r) => r.at === "screen") as CallerRow[]));
  for (const f of readdirSync(dir).filter((f) => f.startsWith("server-"))) turns.push(...(rows(`${dir}/${f}`).filter((r) => r.at === "turn") as TurnRow[]));
}

const num = (s: Span, key: string) => Number(s.data[key] ?? 0);
/** Two clocks may differ by this much before it is worth a line in the report. */
const CLOSE_MS = 50;
const readyGap: number[] = [];
const callerGap: number[] = [];
const problems: string[] = [];
let missing = 0;
let tokensLog = 0;
let tokensSentry = 0;
let callsLog = 0;
let callsSentry = 0;
let stoppedLog = 0;
let stoppedSentry = 0;
let lost = 0;

for (const t of turns) {
  const where = `${t.version} ${t.question} round ${t.round} (${t.trace})`;
  const file = `${traceDir}/${t.trace}.json`;
  if (!existsSync(file)) {
    missing++;
    problems.push(`${where}: not in Sentry`);
    continue;
  }
  const spans = readTrace(JSON.parse(readFileSync(file, "utf8")));
  const agent = spans.find((s) => s.op === "gen_ai.invoke_agent");
  const chats = spans.filter((s) => s.op === "gen_ai.chat");
  if (!agent) {
    problems.push(`${where}: no agent span`);
    continue;
  }
  // Sentry's own span times: from the request arriving to the agent being done.
  const request = spans.filter((s) => s.op === "http.server" && s.start <= agent.start).sort((a, b) => b.start - a.start)[0];
  const gap = Math.abs((agent.end - (request ?? agent).start) * 1000 - t.readyMs);
  readyGap.push(gap);
  if (gap > CLOSE_MS) problems.push(`${where}: ready times are ${Math.round(gap)} ms apart`);
  callsLog += t.calls.length;
  callsSentry += chats.length;
  stoppedLog += t.calls.filter((c) => c.stopped).length;
  const verdicts = checkSpans(spans).calls.map((c) => c.verdict);
  stoppedSentry += verdicts.filter((v) => v === "stopped").length;
  // Our log keeps a call when it comes back. One that never did is only in the trace.
  const gone = t.outcome === "fallback" ? verdicts.filter((v) => v === "failed").length : 0;
  lost += gone;
  if (chats.length - gone !== t.calls.length) problems.push(`${where}: ${t.calls.length} model calls in our log, ${chats.length} in Sentry`);
  const mine = t.calls.reduce((n, c) => n + (c.usage?.promptTokens ?? 0) + (c.usage?.completionTokens ?? 0), 0);
  const theirs = chats.reduce((n, c) => n + num(c, "gen_ai.usage.input_tokens") + num(c, "gen_ai.usage.output_tokens"), 0);
  tokensLog += mine;
  tokensSentry += theirs;
  if (mine !== theirs) problems.push(`${where}: ${mine} tokens in our log, ${theirs} in Sentry`);

  // The caller's own clock, for answers that came straight away.
  const seen = caller.filter((r) => r.session === t.session);
  const got = seen.find((r) => r.reply === t.reply && r.kind !== "hold");
  if (!got) problems.push(`${where}: the caller never got this answer`);
  else if (!t.held) {
    callerGap.push(got.ms - t.readyMs);
    if (Math.abs(got.ms - t.readyMs) > CLOSE_MS) problems.push(`${where}: the caller waited ${Math.round(got.ms - t.readyMs)} ms longer than the server says`);
  }
}

const ms = (n: number) => `${n.toFixed(1)} ms`;
console.log(`${turns.length} answers in our log, ${turns.length - missing} of them found in Sentry`);
console.log(`model calls: ${callsLog} in our log, ${callsSentry} in Sentry; stopped ones among them: ${stoppedLog} and ${stoppedSentry}`);
if (lost) console.log(`             ${lost} of those in Sentry never came back, so our log does not have them`);
console.log(`tokens:      ${tokensLog} in our log, ${tokensSentry} in Sentry`);
console.log(`"answer ready" time, our log against Sentry's spans: middle ${ms(percentile(readyGap, 0.5))}, at most ${ms(Math.max(...readyGap))} apart`);
console.log(`caller's clock minus server's clock, on first-screen answers: middle ${ms(percentile(callerGap, 0.5))}, largest ${ms(Math.max(...callerGap))}`);
console.log(problems.length ? `\n${problems.length} differences:\n  ${problems.slice(0, 20).join("\n  ")}` : "\nno differences");
