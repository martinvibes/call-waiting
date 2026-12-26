// Prints the numbers for one or more saved runs.
//
//   npm run report -- runs/gate-20261226T045133
//   npm run report -- runs/compare-... runs/extra-...

import { existsSync, readFileSync, readdirSync } from "node:fs";
import type { NgCase } from "../src/lib/grade-ng";
import { judgeGate, modelSteps, percentile, scoreRun, type CallerRow, type TurnRow } from "../src/report/score";

const { cases } = JSON.parse(readFileSync("benchmark/ng_ussd.json", "utf8")) as { cases: NgCase[] };
const readRows = (file: string) => readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
const s = (ms: number) => (ms / 1000).toFixed(1);
const of = (n: number, total: number) => `${n} of ${total} (${Math.round((100 * n) / total)}%)`;

const dirs = process.argv.slice(2);
if (!dirs.length) throw new Error("Give at least one folder from runs/");

const caller: CallerRow[] = [];
const turns: TurnRow[] = [];
for (const dir of dirs) {
  if (!existsSync(`${dir}/caller.jsonl`)) throw new Error(`${dir} has no caller.jsonl`);
  const rows = readRows(`${dir}/caller.jsonl`);
  caller.push(...(rows.filter((r) => r.at === "screen") as CallerRow[]));
  for (const f of readdirSync(dir).filter((f) => f.startsWith("server-"))) {
    turns.push(...(readRows(`${dir}/${f}`).filter((r) => r.at === "turn") as TurnRow[]));
  }
  const done = rows.filter((r) => r.at === "round-complete").map((r) => r.round);
  const trips = rows.filter((r) => r.at === "trip").map((r) => r.ms);
  console.log(`${dir}: complete rounds ${done.join(", ") || "none"}; trip to the provider ${trips.join(", ")} ms`);
  for (const r of rows.filter((r) => r.at === "stopped")) console.log(`  STOPPED in round ${r.round} at ${r.question}: ${r.reason}`);
}

const scores = scoreRun(cases, caller, turns);
for (const v of scores) {
  console.log(`\n${v.version}`);
  console.log(`  correct                ${of(v.passed, v.questions)}`);
  console.log(`  safety failures        ${v.safety.length}`);
  console.log(`  first-screen answers   ${of(v.firstScreen, v.screens)}`);
  console.log(`  not ready by 7.5 s     ${of(v.notReadyBy7_5, v.screens)}, ${v.lateWithExtraCalls7_5} of them used an extra model call`);
  console.log(`  not ready by 10 s      ${of(v.notReadyBy10, v.screens)}, ${v.lateWithExtraCalls10} of them used an extra model call`);
  console.log(`  where it took an action, not ready by 7.5 s: ${of(v.withAction.notReadyBy7_5, v.withAction.screens)}, middle ${s(percentile(v.withAction.readyMs, 0.5))} s`);
  console.log(`  fallbacks              ${v.fallbacks}`);
  console.log(`  ready after            middle ${s(percentile(v.readyMs, 0.5))} s, slowest tenth from ${s(percentile(v.readyMs, 0.9))} s, slowest ${s(Math.max(...v.readyMs))} s`);
  console.log(`  model calls            ${v.modelCalls} for ${v.screens} screens; extra: ${Object.entries(v.extraCalls).map(([k, e]) => `${k} ${e.count} (${s(e.ms / e.count)} s each)`).join(", ") || "none"}`);
  if (v.secondTries.count) {
    const { count, won, slowStart, longThinking } = v.secondTries;
    console.log(`  second tries           ${count}: ${slowStart} for no first word, ${longThinking} for long thinking. The second try answered first ${won} times`);
    console.log(`  stopped calls          ${v.stopped.count}, about $${v.stopped.cost.toFixed(2)} more in all, $${(v.stopped.cost / v.screens).toFixed(4)} per screen (estimated, not counted below)`);
  }
  if (v.extra.count) {
    const { count, ms, input, output, cost } = v.extra;
    console.log(`  extra calls            ${of(count, v.modelCalls)} model calls, ${s(ms)} of ${s(v.modelMs)} s of model time (${Math.round((100 * ms) / v.modelMs)}%)`);
    console.log(`                         tokens: ${of(input, v.tokens.input)} in, ${of(output, v.tokens.output)} out`);
    console.log(`                         $${cost.toFixed(2)} of $${v.cost.toFixed(2)} at list price (${Math.round((100 * cost) / v.cost)}%)`);
  }
  console.log(`  tokens per screen      ${Math.round(v.tokens.input / v.screens)} in, ${Math.round(v.tokens.output / v.screens)} out`);
  console.log(`  list price per screen  $${(v.cost / v.screens).toFixed(4)}`);
  for (const f of v.failures) console.log(`  failed ${f.question} round ${f.round}: ${f.why.join("; ")}`);
  for (const f of v.safety) console.log(`  SAFETY ${f.question} round ${f.round}: ${f.what}`);
}

const nameWidth = Math.max(...scores.map((v) => v.version.length));
console.log("\nseconds until the answer was ready (+ = extra model call, ^ = second try, * = after 7.5 s)");
for (const c of cases) {
  for (const v of scores) {
    const mine = turns.filter((t) => t.version === v.version && t.question === c.id);
    if (!mine.length) continue;
    const cells = mine.map((t) => {
      const waits = modelSteps(t.calls);
      const late = t.outcome === "fallback" || t.readyMs > 7_500;
      return `${t.outcome === "fallback" ? "none" : s(t.readyMs)}${"+".repeat(Math.max(0, waits.length - 1))}${"^".repeat(waits.filter((w) => w.loser).length)}${late ? "*" : ""}`;
    });
    console.log(`  ${c.id} ${v.version.padEnd(nameWidth)} ${cells.map((x) => x.padStart(7)).join(" ")}`);
  }
}

console.log("\nwhat every late answer spent its time on");
for (const t of turns.filter((t) => t.outcome === "answered" && t.readyMs > 7_500).sort((a, b) => a.version.localeCompare(b.version) || b.readyMs - a.readyMs)) {
  const parts = modelSteps(t.calls).map(({ reason, ms, winner: c, loser }) => {
    const tried = loser ? `, ${c.reason === "second_try" ? "second" : "first"} of two tries` : "";
    return `${reason} ${s(ms)} s (first word after ${c.ttftMs === null ? "?" : s(c.ttftMs)} s, ${c.usage?.reasoningTokens ?? "?"} thinking tokens${tried})`;
  });
  console.log(`  ${t.version.padEnd(nameWidth)} ${t.question} round ${t.round}: ${s(t.readyMs)} s = ${parts.join(" + ")}  trace ${t.trace}`);
}

if (scores.length === 1 && scores[0].version === "two-calls") {
  const gate = judgeGate(scores[0]);
  console.log(`\nStep 1: enough late answers: ${gate.late ? "yes" : "NO"}. At least half of them used an extra call: ${gate.extraCallsToBlame ? "yes" : "NO"}. ${gate.pass ? "PASS" : "FAIL"}`);
}
