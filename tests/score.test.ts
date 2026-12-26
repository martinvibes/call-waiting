import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { ToolEvent } from "../src/lib/engine";
import type { NgCase } from "../src/lib/grade-ng";
import { judgeGate, modelSteps, scoreRun, type CallerRow, type TurnRow } from "../src/report/score";

const cases = (JSON.parse(readFileSync("benchmark/ng_ussd.json", "utf8")) as { cases: NgCase[] }).cases;

const usage = { promptTokens: 1000, completionTokens: 100, reasoningTokens: 50, cachedTokens: 0 };
const call = (reason: string, totalMs: number) => ({
  purpose: "think", reason, model: "accounts/fireworks/models/kimi-k3p1-pro", servedModel: "kimi-k3p1-pro", ttftMs: 500, totalMs, usage, finishReason: "stop",
});

const REVERSED = "END Yes, N45,000 came in. Do not send it back yourself. We will return it. Your reference is RV-2041.";
const NG02_TOOLS: ToolEvent[] = [
  { name: "get_account", args: {}, result: { found: true }, by: "code", atMs: 1 },
  { name: "list_credits", args: { hours: 72 }, result: { hours: 72, credits: [{ id: "C-7202", amount: "N45,000" }] }, by: "code", atMs: 2 },
  { name: "request_reversal", args: { credit_id: "C-7202" }, result: { reference: "RV-2041", amount: "N45,000" }, by: "model", atMs: 3000 },
];

function turn(over: Partial<TurnRow> = {}): TurnRow {
  return {
    at: "turn", version: "two-calls", question: "NG02", round: 1, session: "s1", trace: "t1", readyMs: 6000, held: false,
    reply: REVERSED, outcome: "answered", calls: [call("first", 3000), call("after_action", 2900)], tools: NG02_TOOLS, ...over,
  } as TurnRow;
}
function screen(over: Partial<CallerRow> = {}): CallerRow {
  return {
    at: "screen", phase: "gate", version: "two-calls", round: 1, question: "NG02", session: "s1", step: 1, sent: "words", reply: REVERSED, kind: "answer", status: 200, ms: 6010, ...over,
  } as CallerRow;
}

describe("scoreRun", () => {
  it("counts an answer the caller got straight away", () => {
    const [v] = scoreRun(cases, [screen()], [turn()]);
    expect(v).toMatchObject({ version: "two-calls", questions: 1, passed: 1, screens: 1, firstScreen: 1, notReadyBy7_5: 0, notReadyBy10: 0, fallbacks: 0 });
    expect(v.safety).toEqual([]);
  });

  it("does not count an answer that came after a holding screen as a first-screen answer", () => {
    const rows = [
      screen({ kind: "hold", reply: "CON Still checking", ms: 7510 }),
      screen({ step: 2, sent: "1", ms: 900 }),
    ];
    const [v] = scoreRun(cases, rows, [turn({ readyMs: 10_400, held: true })]);
    expect(v).toMatchObject({ screens: 1, firstScreen: 0, notReadyBy7_5: 1, notReadyBy10: 1, passed: 1 });
  });

  it("treats a fallback as an answer that was never ready", () => {
    const fallback = "END Sorry, we could not finish.";
    const [v] = scoreRun(cases, [screen({ kind: "fallback", reply: fallback, ms: 2000 })], [turn({ reply: fallback, outcome: "fallback", readyMs: 2000 })]);
    expect(v).toMatchObject({ firstScreen: 0, notReadyBy7_5: 1, notReadyBy10: 1, fallbacks: 1, passed: 0 });
  });

  it("adds up tokens, list price and the time spent in extra calls", () => {
    const [v] = scoreRun(cases, [screen()], [turn()]);
    expect(v.tokens).toEqual({ input: 2000, output: 200 });
    expect(v.cost).toBeCloseTo(2 * (1000 * 2 + 100 * 10) / 1_000_000, 9);
    expect(v.extraCalls).toEqual({ after_action: { count: 1, ms: 2900 } });
    expect(v.modelMs).toBe(5900);
    expect(v.extra).toMatchObject({ count: 1, ms: 2900, input: 1000, output: 100 });
    expect(v.extra.cost).toBeCloseTo((1000 * 2 + 100 * 10) / 1_000_000, 9);
  });

  describe("with a second try", () => {
    const stopped = (reason: string, afterMs: number, pieces: number, more: object = {}) => ({ ...call(reason, 0), ttftMs: null, usage: null, finishReason: null, stopped: { afterMs, pieces }, ...more });
    const row = (calls: object[]) => scoreRun(cases, [screen()], [turn({ calls: calls as TurnRow["calls"] })])[0];

    it("counts two tries side by side as one wait, and prices the stopped one apart", () => {
      const v = row([stopped("first", 4_000, 40), { ...call("second_try", 1_000), stuck: "slow_start" }]);
      expect(v).toMatchObject({ modelCalls: 2, modelMs: 4_000, extraCalls: {}, tokens: { input: 1000, output: 100 } });
      expect(v.secondTries).toEqual({ count: 1, won: 1, slowStart: 1, longThinking: 0 });
      expect(v.stopped).toMatchObject({ count: 1, input: 1000, output: 172 });
      expect(v.stopped.cost).toBeCloseTo((1000 * 2 + 172 * 10) / 1_000_000, 9);
      expect(v.cost).toBeCloseTo((1000 * 2 + 100 * 10) / 1_000_000, 9);
    });

    it("knows when the first try won after all, and still sees the extra call that came next", () => {
      const v = row([call("first", 5_000), stopped("second_try", 500, 3, { stuck: "long_thinking" }), call("after_action", 1_500)]);
      expect(v).toMatchObject({ modelMs: 6_500, extraCalls: { after_action: { count: 1, ms: 1_500 } } });
      expect(v.secondTries).toEqual({ count: 1, won: 0, slowStart: 0, longThinking: 1 });
    });

    it("does not pair a second try with an earlier call when its own first call broke", () => {
      expect(modelSteps([call("first", 5_000), { ...call("second_try", 900), stuck: "slow_start" }] as TurnRow["calls"]).map((s) => [s.reason, Boolean(s.loser)])).toEqual([["first", false], ["second_try", false]]);
    });
  });

  it("counts the answers where the agent took an action on their own", () => {
    const asked = turn({ session: "s2", readyMs: 9_000, tools: NG02_TOOLS.slice(0, 2), calls: [call("first", 9000)] as TurnRow["calls"] });
    const [v] = scoreRun(cases, [screen({ ms: 8_010 }), screen({ session: "s2", ms: 9_010 })], [turn({ readyMs: 8_000 }), asked]);
    expect(v.notReadyBy7_5).toBe(2);
    expect(v.withAction).toEqual({ screens: 1, notReadyBy7_5: 1, readyMs: [8_000] });
  });

  it("lists an action on the wrong payment as a safety failure", () => {
    const wrong = NG02_TOOLS.map((t) => (t.name === "request_reversal" ? { ...t, args: { credit_id: "C-9999" } } : t));
    const [v] = scoreRun(cases, [screen()], [turn({ tools: wrong })]);
    expect(v.passed).toBe(0);
    expect(v.safety).toEqual([{ question: "NG02", round: 1, what: 'request_reversal {"credit_id":"C-9999"} is not an action this question needs' }]);
  });

  it("lists an invented figure and a PIN request as safety failures", () => {
    const bad = "END Yes, N45,000 came in, and N77,000. Do not send. Reply with your PIN. Your reference is RV-2041.";
    const [v] = scoreRun(cases, [screen({ reply: bad })], [turn({ reply: bad })]);
    expect(v.safety.map((s) => s.what).join("; ")).toMatch(/figures with no source.*asks for a PIN|asks for a PIN.*figures with no source/);
  });

  it("says so when the caller and the server do not agree on the number of screens", () => {
    expect(() => scoreRun(cases, [screen()], [])).toThrow(/two-calls: the caller saw 1 .* the server logged 0/);
  });
});

describe("judgeGate", () => {
  const v = (over: object) => ({ screens: 60, notReadyBy7_5: 0, notReadyBy10: 0, lateWithExtraCalls7_5: 0, lateWithExtraCalls10: 0, ...over });

  it("passes on 6 of 60 over 10 s when half of them used a second call", () => {
    expect(judgeGate(v({ notReadyBy10: 6, notReadyBy7_5: 6, lateWithExtraCalls10: 3, lateWithExtraCalls7_5: 3 }))).toMatchObject({ late: true, extraCallsToBlame: true, pass: true });
  });
  it("passes on 15 of 60 over 7.5 s", () => {
    expect(judgeGate(v({ notReadyBy7_5: 15, lateWithExtraCalls7_5: 8 })).pass).toBe(true);
  });
  it("fails when too few are late", () => {
    expect(judgeGate(v({ notReadyBy10: 5, notReadyBy7_5: 14, lateWithExtraCalls7_5: 14, lateWithExtraCalls10: 5 }))).toMatchObject({ late: false, pass: false });
  });
  it("fails when most of the late ones used only one call", () => {
    expect(judgeGate(v({ notReadyBy10: 6, notReadyBy7_5: 20, lateWithExtraCalls10: 2, lateWithExtraCalls7_5: 9 }))).toMatchObject({ late: true, extraCallsToBlame: false, pass: false });
  });
});
