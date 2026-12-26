// Writes the recorded calls that the web page plays back, from the saved runs.
//
//   npm run export -- <folder with downloaded traces> runs/compare-... runs/extra-...
//
// Every call in those runs goes in, good or bad. Nothing is picked by hand except
// the few sample traces for the "check your own trace" box, named in SAMPLES.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { checkSpans, readTrace, type CheckedCall } from "../src/check/echo";
import { ACTION_TOOLS } from "../src/lib/demopay";
import type { Step } from "../src/lib/engine";
import { gradeCase, type NgCase } from "../src/lib/grade-ng";
import { redactSecrets } from "../src/lib/redact";
import type { RecordedAnswer, RecordedCall, RecordedStep, Recordings } from "../src/report/recorded";
import { guessStopped, modelSteps, type CallerRow, type TurnRow } from "../src/report/score";
import { costOf } from "../src/trace/prices";

const PRESS_AFTER_S = 2;
const OUT = "site/public";

const [traceDir, ...runDirs] = process.argv.slice(2);
if (!traceDir || !runDirs.length) throw new Error("Give the folder with the traces, then at least one folder from runs/");

type LoggedTurn = TurnRow & { steps: Step[] };
const rows = (file: string) => readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l) as Record<string, unknown>);
const { cases } = JSON.parse(readFileSync("benchmark/ng_ussd.json", "utf8")) as { cases: NgCase[] };
/** Seconds, kept to the millisecond, so the page rounds the same number the report does. */
const secs = (ms: number) => Math.round(ms) / 1000;

function stepsOf(turn: LoggedTurn): RecordedStep[] {
  const checked: CheckedCall[] = checkSpans(readTrace(JSON.parse(readFileSync(`${traceDir}/${turn.trace}.json`, "utf8")))).calls.filter((c) => c.verdict !== "stopped");
  const waits = modelSteps(turn.calls);
  let model = 0;
  let tool = 0;
  return turn.steps.map((s, i): RecordedStep => {
    const base = { from: secs(s.startMs), to: secs(s.endMs) };
    if (s.kind === "system") {
      // The agent gave up. The log keeps only calls that came back, so the lost one is taken from the trace.
      const lost = checked[model++];
      if (turn.outcome !== "fallback" || lost?.verdict !== "failed") throw new Error(`${turn.trace}: gave up, but the trace has no lost AI call`);
      const before = turn.steps[i - 1];
      const reason = before?.kind === "action" ? "after_action" : before?.kind === "lookup" ? "after_lookup" : "first";
      return { kind: "model", from: secs(before?.endMs ?? 0), to: base.to, reason, verdict: "failed", copied: [] };
    }
    if (s.kind === "model") {
      const wait = waits[model];
      const seen = checked[model++];
      if (!wait || !seen) throw new Error(`${turn.trace}: the log and the trace do not have the same AI calls`);
      const { reason, winner: c, loser } = wait;
      const second = [c, loser].find((x) => x?.reason === "second_try");
      const secondFrom = second ? s.endMs - (second.stopped?.afterMs ?? second.totalMs) : s.startMs;
      return {
        kind: "model", ...base, reason, verdict: seen.verdict, copied: seen.copied.map((x) => x.value),
        // Counted from the start of the wait, also when the second try said it.
        firstWord: c.ttftMs === null ? undefined : secs((second === c ? secondFrom - s.startMs : 0) + c.ttftMs),
        tokensIn: c.usage?.promptTokens, tokensOut: c.usage?.completionTokens, cost: costOf(c.model, c.usage)?.total,
        secondTry: second?.stuck && loser ? { from: secs(secondFrom), why: second.stuck, won: second === c, stoppedCost: guessStopped(c, loser).cost } : undefined,
      };
    }
    if (s.kind === "lookup" || s.kind === "action") {
      const t = turn.tools[tool++];
      const isAction = ACTION_TOOLS.includes(t?.name ?? "");
      return {
        kind: isAction ? "action" : "lookup", ...base, tool: t?.name,
        reference: typeof t?.result.reference === "string" ? t.result.reference : undefined,
        prepared: turn.prepared?.used && typeof t?.args.screen === "string" ? t.args.screen : undefined,
      };
    }
    return { kind: "check", ...base };
  });
}

const calls: RecordedCall[] = [];
for (const dir of runDirs) {
  const caller = rows(`${dir}/caller.jsonl`).filter((r) => r.at === "screen") as CallerRow[];
  const turns = readdirSync(dir).filter((f) => f.startsWith("server-")).flatMap((f) => rows(`${dir}/${f}`).filter((r) => r.at === "turn")) as LoggedTurn[];
  for (const session of new Set(caller.map((r) => r.session))) {
    const seen = caller.filter((r) => r.session === session).sort((a, b) => a.step - b.step);
    const log = turns.filter((t) => t.session === session);
    const answers: RecordedAnswer[] = [];
    let clock = 0;
    for (const [i, row] of seen.entries()) {
      const afterHold = seen[i - 1]?.kind === "hold";
      if (!afterHold) {
        const turn = log[answers.length];
        answers.push({ say: redactSecrets(row.sent).text, ready: turn.outcome === "answered" ? secs(turn.readyMs) : null, screens: [], pressed: [], steps: stepsOf(turn), trace: turn.trace });
        clock = 0;
      } else {
        clock += PRESS_AFTER_S;
        answers.at(-1)!.pressed.push(secs(clock * 1000));
      }
      clock += row.ms / 1000;
      answers.at(-1)!.screens.push({ at: secs(clock * 1000), kind: row.kind, text: row.reply });
    }
    // Nothing after the last screen matters to the caller.
    for (const a of answers.filter((x) => x.ready === null)) {
      for (const s of a.steps) s.to = Math.min(s.to, a.screens.at(-1)!.at);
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
  slow: { version: "two-calls", question: "NG03", round: 4 },
  fixed: { version: "one-call", question: "NG03", round: 4 },
  repeat: { version: "two-calls", question: "NG07", round: 5 },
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
