// Writes the recorded calls that the web page plays back, from the saved runs.
//
//   npm run export -- <folder with downloaded traces> runs/compare-... runs/extra-...
//
// Every call of the versions in SHOWN goes in, good or bad. Nothing is picked by hand except
// the few sample traces for the "check your own trace" box, named in SAMPLES.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { checkSpans, readTrace, type CheckedCall } from "../src/check/echo";
import { asksForSecret } from "../src/lib/checks";
import { ACTION_TOOLS } from "../src/lib/demopay";
import { gradeCase, type NgCase } from "../src/lib/grade-ng";
import { redactSecrets } from "../src/lib/redact";
import type { RecordedAnswer, RecordedCall, RecordedStep, Recordings } from "../src/report/recorded";
import { readRun, type LoggedTurn } from "../src/report/runs";
import { modelSteps } from "../src/report/score";
import { costOf } from "../src/trace/prices";
import type { VersionName } from "../src/versions";

/** The page shows these. The version with a second try was measured too, and taken out (PROTOCOL.md, step 4). */
const SHOWN: VersionName[] = ["two-calls", "one-call", "one-call-low"];
const PRESS_AFTER_S = 2;
const OUT = "site/public";

const [traceDir, ...runDirs] = process.argv.slice(2);
if (!traceDir || !runDirs.length) throw new Error("Give the folder with the traces, then at least one folder from runs/");

const { cases } = JSON.parse(readFileSync("benchmark/ng_ussd.json", "utf8")) as { cases: NgCase[] };
/** Seconds, kept to the millisecond, so the page rounds the same number the report does. */
const secs = (ms: number) => Math.round(ms) / 1000;

function stepsOf(turn: LoggedTurn): RecordedStep[] {
  const checked: CheckedCall[] = checkSpans(readTrace(JSON.parse(readFileSync(`${traceDir}/${turn.trace}.json`, "utf8")))).calls;
  const waits = modelSteps(turn.calls);
  let model = 0;
  let tool = 0;
  return turn.steps.map((s): RecordedStep => {
    const base = { from: secs(s.startMs), to: secs(s.endMs) };
    if (s.kind === "model") {
      const wait = waits[model];
      const seen = checked[model++];
      if (!wait || !seen) throw new Error(`${turn.trace}: the log and the trace do not have the same AI calls`);
      const { reason, winner: c } = wait;
      return {
        kind: "model", ...base, reason, verdict: seen.verdict, copied: seen.copied.map((x) => x.value), firstWord: c.ttftMs === null ? undefined : secs(c.ttftMs),
        tokensIn: c.usage?.promptTokens, tokensOut: c.usage?.completionTokens, cost: costOf(c.model, c.usage)?.total,
      };
    }
    if (s.kind === "check") return { kind: "check", ...base };
    if (s.kind === "system") throw new Error(`${turn.trace}: the agent gave up here, and the page cannot show that`);
    const t = turn.tools[tool++];
    if (!ACTION_TOOLS.includes(t?.name ?? "")) return { kind: "lookup", ...base, tool: t?.name };
    const written = typeof t.args.screen === "string" ? t.args.screen : undefined;
    // The page says a refused screen was a good warning in Pidgin. The check as it is now has to agree.
    if (turn.prepared?.used === false && (!written || turn.prepared.why !== "the screen broke a rule: secret" || asksForSecret(written))) throw new Error(`${turn.trace}: a screen was refused for another reason`);
    return {
      kind: "action", ...base, tool: t.name,
      reference: typeof t.result.reference === "string" ? t.result.reference : undefined,
      prepared: turn.prepared?.used ? written : undefined,
      refused: turn.prepared?.used === false ? written : undefined,
    };
  });
}

const calls: RecordedCall[] = [];
for (const dir of runDirs) {
  const { caller: everyone, turns } = readRun(dir);
  const caller = everyone.filter((r) => SHOWN.includes(r.version));
  for (const session of new Set(caller.map((r) => r.session))) {
    const seen = caller.filter((r) => r.session === session).sort((a, b) => a.step - b.step);
    const log = turns.filter((t) => t.session === session);
    const answers: RecordedAnswer[] = [];
    let clock = 0;
    for (const [i, row] of seen.entries()) {
      if (row.kind === "fallback") throw new Error(`${session}: the caller got no answer, and the page cannot show that`);
      const afterHold = seen[i - 1]?.kind === "hold";
      if (!afterHold) {
        const turn = log[answers.length];
        answers.push({ say: redactSecrets(row.sent).text, ready: secs(turn.readyMs), screens: [], pressed: [], steps: stepsOf(turn), trace: turn.trace });
        clock = 0;
      } else {
        clock += PRESS_AFTER_S;
        answers.at(-1)!.pressed.push(secs(clock * 1000));
      }
      clock += row.ms / 1000;
      answers.at(-1)!.screens.push({ at: secs(clock * 1000), kind: row.kind, text: row.reply });
    }
    const { version, question, round } = seen[0];
    const spec = cases.find((c) => c.id === question)!;
    const { passed } = gradeCase(spec, { screens: seen.filter((r) => r.kind !== "hold").map((r) => r.reply), tools: log.flatMap((t) => t.tools) });
    calls.push({ version, question, round, correct: passed, answers });
  }
}
calls.sort((a, b) => a.question.localeCompare(b.question) || a.round - b.round || a.version.localeCompare(b.version));

const out: Recordings = { recordedOn: "26 December 2026", questions: cases.map(({ id, title }) => ({ id, title })), calls };
mkdirSync(`${OUT}/traces`, { recursive: true });
writeFileSync(`${OUT}/calls.json`, JSON.stringify(out));
console.log(`${calls.length} calls, ${calls.reduce((n, c) => n + c.answers.length, 0)} answers -> ${OUT}/calls.json`);

// ---------- sample traces for the checker box ----------

/** Only our own fields. Drops what Sentry adds about the laptop. */
const KEEP = /^(gen_ai\.|agent\.|ussd\.|test\.|span\.status$)/;
type RawSpan = { span_id: string; parent_span_id: string | null; op: string; name: string; start_timestamp: number; end_timestamp: number; data: Record<string, unknown>; children?: RawSpan[] };
const slim = (s: RawSpan): RawSpan => ({
  span_id: s.span_id, parent_span_id: s.parent_span_id, op: s.op, name: s.name, start_timestamp: s.start_timestamp, end_timestamp: s.end_timestamp,
  data: Object.fromEntries(Object.entries(s.data).filter(([k]) => KEEP.test(k))),
  children: (s.children ?? []).map(slim),
});
const SAMPLES: Record<string, { version: string; question: string; round: number }> = {
  slow: { version: "two-calls", question: "NG03", round: 28 },
  fixed: { version: "one-call-low", question: "NG03", round: 28 },
  repeat: { version: "two-calls", question: "NG07", round: 25 },
};
for (const [name, want] of Object.entries(SAMPLES)) {
  const call = calls.find((c) => c.version === want.version && c.question === want.question && c.round === want.round);
  if (!call) throw new Error(`No recorded call for the ${name} sample`);
  const raw = JSON.parse(readFileSync(`${traceDir}/${call.answers[0].trace}.json`, "utf8")) as { traceId: string; spans: RawSpan[] };
  writeFileSync(`${OUT}/traces/${name}.json`, JSON.stringify({ traceId: raw.traceId, spans: raw.spans.map(slim) }, null, 1));
}
// Not ours to pick from the runs: the agent in examples/mug-shop, recorded by Sentry's own Vercel AI integration.
const SHOP = "0f5ff78dcfae4a0ab8d38260889b88b6";
const shop = JSON.parse(readFileSync(`${traceDir}/${SHOP}.json`, "utf8")) as { traceId: string; spans: RawSpan[] };
writeFileSync(`${OUT}/traces/shop.json`, JSON.stringify({ traceId: shop.traceId, spans: shop.spans.map(slim) }, null, 1));
console.log(`${Object.keys(SAMPLES).length + 1} sample traces -> ${OUT}/traces/`);
