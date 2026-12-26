import { describe, expect, it } from "vitest";
import { answerTurn, type LlmCaller } from "../src/lib/engine";
import type { ChatRequest, ModelCall } from "../src/lib/fireworks";
import { askWatched, Outrun } from "../src/lib/second-try";

const WAIT = { slowStart: 30, longThinking: 60 };
const REQ: ChatRequest = { model: "m", messages: [] };

const done = (content: string, more: Partial<ModelCall> = {}): ModelCall => ({
  model: "m", servedModel: "m", content, reasoning: "", toolCalls: [], finishReason: "stop", ttftMs: 1, totalMs: 2, usage: null, ...more,
});

/** One pretend call: first piece after `first` ms, starts answering after `answers`, ends after `ends`. */
type Script = { first?: number; answers?: number; ends?: number; fails?: number; says?: string; result?: Partial<ModelCall> };

function provider(...scripts: Script[]) {
  const seen: { req: ChatRequest; stopped: boolean }[] = [];
  const llm: LlmCaller = (req) => {
    const s = scripts[Math.min(seen.length, scripts.length - 1)];
    const row = { req, stopped: false };
    seen.push(row);
    return new Promise((resolve, reject) => {
      const timers: NodeJS.Timeout[] = [];
      const at = (ms: number | undefined, run: () => void) => ms !== undefined && timers.push(setTimeout(run, ms));
      at(s.first, () => req.onToken?.("thinking"));
      at(s.answers, () => req.onToken?.("answer"));
      at(s.ends, () => resolve(done(s.says ?? "", s.result)));
      at(s.fails, () => reject(new Error("provider broke")));
      req.signal?.addEventListener("abort", () => {
        timers.forEach(clearTimeout);
        row.stopped = true;
        reject(req.signal!.reason);
      });
    });
  };
  return { llm, seen };
}

const watched = async (...scripts: Script[]) => {
  const { llm, seen } = provider(...scripts);
  const why: (string | null)[] = [];
  const call = await askWatched(REQ, (req, stuck) => (why.push(stuck), llm(req)), WAIT);
  return { said: call.content, why, seen };
};

describe("a second try when the model is stuck", () => {
  it("asks once when the answer comes in time", async () => {
    const r = await watched({ first: 5, answers: 10, ends: 20, says: "one" });
    expect(r).toMatchObject({ said: "one", why: [null] });
  });

  it("asks once when a long answer is already being written", async () => {
    const r = await watched({ first: 5, answers: 40, ends: 110, says: "one" });
    expect(r).toMatchObject({ said: "one", why: [null] });
  });

  it("asks again when no word has come, uses the second answer and stops the first call", async () => {
    const r = await watched({}, { first: 5, ends: 10, says: "two" });
    expect(r).toMatchObject({ said: "two", why: [null, "slow_start"] });
    expect(r.seen.map((s) => s.stopped)).toEqual([true, false]);
    expect(r.seen[0].req.signal!.reason).toBeInstanceOf(Outrun);
  });

  it("asks again when the model is still thinking", async () => {
    const r = await watched({ first: 5 }, { first: 5, ends: 10, says: "two" });
    expect(r).toMatchObject({ said: "two", why: [null, "long_thinking"] });
  });

  it("keeps the first answer when it still comes first, and stops the second call", async () => {
    const r = await watched({ first: 35, ends: 50, says: "one" }, { first: 60, ends: 200, says: "two" });
    expect(r).toMatchObject({ said: "one", why: [null, "slow_start"] });
    expect(r.seen.map((s) => s.stopped)).toEqual([false, true]);
  });

  it("still answers when the second try breaks", async () => {
    const r = await watched({ first: 35, ends: 80, says: "one" }, { fails: 5 });
    expect(r.said).toBe("one");
  });

  it("still answers when the first one breaks after the second was asked", async () => {
    const r = await watched({ fails: 40 }, { first: 5, ends: 30, says: "two" });
    expect(r.said).toBe("two");
  });

  it("fails when both break, and never asks a third time", async () => {
    const { llm, seen } = provider({ fails: 40 }, { fails: 20 });
    await expect(askWatched(REQ, (req) => llm(req), WAIT)).rejects.toThrow("provider broke");
    expect(seen).toHaveLength(2);
  });

  it("stops both when the whole turn runs out of time", async () => {
    const { llm, seen } = provider({}, {});
    const turn = new AbortController();
    setTimeout(() => turn.abort(new Error("turn over")), 60);
    await expect(askWatched({ ...REQ, signal: turn.signal }, (req) => llm(req), WAIT)).rejects.toThrow("turn over");
    expect(seen.map((s) => s.stopped)).toEqual([true, true]);
  });
});

describe("the agent with a second try", () => {
  const GOOD = "END N45,000 came from A. Bello. Do not send it back by hand. We will return it within {HOURS} hours. Ref {REF}.";
  const reversal: Partial<ModelCall> = {
    toolCalls: [{ id: "a", type: "function", function: { name: "request_reversal", arguments: JSON.stringify({ credit_id: "C-7202", screen: GOOD }) } }],
  };
  const ask = (llm: LlmCaller, more: { effort?: "low" } = {}) =>
    answerTurn({
      sessionId: "s1", phone: "+2348010000002", now: new Date("2026-12-19T13:00:00+01:00"), history: [],
      userText: "He sent 45000 by mistake. Should I send it back?", model: "accounts/fireworks/models/kimi-k3p1-pro",
      style: "one-call", secondTry: WAIT, llm, ...more,
    });

  it("runs an action once even when both tries asked for it", async () => {
    // Both answers ask for the reversal. They end at almost the same moment.
    const { llm } = provider({ first: 35, ends: 70, result: reversal }, { first: 5, ends: 39, result: reversal });
    const r = await ask(llm);
    expect(r.outcome).toBe("answered");
    expect(r.tools.filter((t) => t.name === "request_reversal")).toHaveLength(1);
  });

  it("logs the stopped call, and says what was wrong with it", async () => {
    const { llm } = provider({ first: 10 }, { first: 5, ends: 10, result: reversal });
    const r = await ask(llm);
    expect(r.calls.map((c) => c.reason)).toEqual(["first", "second_try"]);
    expect(r.calls[0].stopped).toMatchObject({ pieces: 1 });
    expect(r.calls[0].usage).toBeNull();
    expect(r.calls[1]).toMatchObject({ stuck: "long_thinking" });
    expect(r.calls[1].stopped).toBeUndefined();
  });

  it("asks the model to think less only when told to", async () => {
    const quick = provider({ ends: 5, result: reversal });
    await ask(quick.llm, { effort: "low" });
    const normal = provider({ ends: 5, result: reversal });
    await ask(normal.llm);
    expect(quick.seen[0].req.reasoningEffort).toBe("low");
    expect(normal.seen[0].req.reasoningEffort).toBeUndefined();
  });
});
