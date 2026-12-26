import { describe, expect, it } from "vitest";
import { DEMOPAY_TOOLS } from "../src/lib/demopay";
import { answerTurn, type LlmCaller, type ReplyStyle } from "../src/lib/engine";
import type { ChatMessage, ChatRequest, ModelCall } from "../src/lib/fireworks";
import { SYSTEM_PROMPT } from "../src/lib/handbook";
import { ONE_CALL_PROMPT, ONE_CALL_TOOLS } from "../src/lib/one-call";

const NOW = new Date("2026-12-19T13:00:00+01:00");
const NGOZI = "+2348010000002"; // N45,000 (C-7202) really arrived
const GRACE = "+2348010000004"; // N45,000 (C-7401) is still pending
const BLESSING = "+2348010000005"; // shared a one-time code
const NOBODY = "+2348010000007"; // no DemoPay account

const GOOD = "END N45,000 came from A. Bello. Do not send it back by hand. We will return it within {HOURS} hours. Ref {REF}.";
const SECOND = "END Second call wrote this. Do not send money.";

const action = (name: string, args: Record<string, unknown>, id = "call_a") => ({
  id,
  type: "function" as const,
  function: { name, arguments: JSON.stringify(args) },
});

function fake(...script: Partial<ModelCall>[]) {
  const requests: ChatRequest[] = [];
  const llm: LlmCaller = async (req) => {
    requests.push({ ...req, messages: JSON.parse(JSON.stringify(req.messages)) });
    const step = script[Math.min(requests.length - 1, script.length - 1)];
    return {
      model: req.model,
      servedModel: "fake-model",
      content: "",
      reasoning: "",
      toolCalls: [],
      finishReason: "stop",
      ttftMs: 1,
      totalMs: 2,
      usage: null,
      ...step,
    };
  };
  return { llm, requests };
}

const ask = (llm: LlmCaller, phone = NGOZI, over: { style?: ReplyStyle; history?: ChatMessage[]; userText?: string } = {}) =>
  answerTurn({
    sessionId: "s1",
    phone,
    now: NOW,
    history: [],
    userText: "He sent 45000 by mistake. Should I send it back?",
    model: "accounts/fireworks/models/kimi-k3p1-pro",
    style: "one-call",
    llm,
    ...over,
  });

describe("one-call replies", () => {
  it("fills in the reference and the hours, and never calls the model again", async () => {
    const { llm } = fake({ toolCalls: [action("request_reversal", { credit_id: "C-7202", screen: GOOD })] }, { content: SECOND });
    const r = await ask(llm);
    const ref = r.tools.find((t) => t.name === "request_reversal")!.result.reference;
    expect(r.calls).toHaveLength(1);
    expect(r.reply).toBe(`END N45,000 came from A. Bello. Do not send it back by hand. We will return it within 24 hours. Ref ${ref}.`);
    expect(r.prepared).toEqual({ used: true });
  });

  it("keeps the filled-in screen in the history, so the next turn sees what the caller saw", async () => {
    const { llm } = fake({ toolCalls: [action("request_reversal", { credit_id: "C-7202", screen: GOOD })] });
    const r = await ask(llm);
    expect(r.history.at(-1)).toMatchObject({ role: "assistant", content: r.reply });
    expect(r.reply).not.toMatch(/[{}]/);
  });

  it("never shows 'we will return it' when the reversal was refused", async () => {
    const { llm, requests } = fake({ toolCalls: [action("request_reversal", { credit_id: "C-7401", screen: GOOD })] }, { content: SECOND });
    const r = await ask(llm, GRACE);
    expect(r.reply).toBe(SECOND);
    expect(r.calls.map((c) => c.reason)).toEqual(["first", "after_refusal"]);
    expect(r.prepared).toEqual({ used: false, why: "the action was refused" });
    // The model is told why, so it can write the right screen.
    expect(JSON.stringify(requests[1].messages)).toContain("still pending");
  });

  it.each([
    ["the reference blank is missing", { credit_id: "C-7202", screen: "END We will return it. Do not send money." }, "no {REF} in the screen"],
    ["the model invents a reference as well", { credit_id: "C-7202", screen: "END Ref RV-1111 or {REF}. Do not send money." }, "the screen broke a rule: figures"],
    ["the model invents an amount", { credit_id: "C-7202", screen: "END N99,000 came in. Do not send it. Ref {REF}." }, "the screen broke a rule: figures"],
    ["the screen promises a refund", { credit_id: "C-7202", screen: "END You will get a refund. Ref {REF}." }, "the screen broke a rule: refund"],
    ["the screen is too long", { credit_id: "C-7202", screen: `END ${"Do not send any money to anyone. ".repeat(6)}Ref {REF}.` }, "the screen broke a rule: length"],
    ["there is no screen", { credit_id: "C-7202" }, "no {REF} in the screen"],
    ["the screen is not text", { credit_id: "C-7202", screen: { text: "{REF}" } }, "no {REF} in the screen"],
  ])("falls back to the second call when %s", async (_name, args, why) => {
    const { llm } = fake({ toolCalls: [action("request_reversal", args)] }, { content: SECOND });
    const r = await ask(llm);
    expect(r.reply).toBe(SECOND);
    expect(r.calls).toHaveLength(2);
    expect(r.prepared).toEqual({ used: false, why });
  });

  it("falls back when a blank has no value: a freeze has no hours", async () => {
    const screen = "END Your account is locked for {HOURS} hours. Call 0800 000 0000. Ref {REF}.";
    const { llm } = fake({ toolCalls: [action("freeze_account", { screen })] }, { content: SECOND });
    const r = await ask(llm, BLESSING, { userText: "I don already give am my OTP" });
    expect(r.reply).toBe(SECOND);
    expect(r.prepared).toEqual({ used: false, why: "a blank was left unfilled" });
  });

  it("falls back when two tools ran, because the screen can only speak for one", async () => {
    const { llm } = fake(
      {
        toolCalls: [
          action("freeze_account", { screen: "END Locked. Ref {REF}." }, "a"),
          action("record_scam_report", { screen: "END Reported. Ref {REF}." }, "b"),
        ],
      },
      { content: SECOND },
    );
    const r = await ask(llm, BLESSING, { userText: "I don already give am my OTP" });
    expect(r.reply).toBe(SECOND);
    expect(r.prepared).toEqual({ used: false, why: "more than one tool ran" });
  });

  it("accepts a blank written in small letters", async () => {
    const { llm } = fake({ toolCalls: [action("freeze_account", { screen: "END We locked your account. Call 0800 000 0000. Ref {ref}." })] });
    const r = await ask(llm, BLESSING, { userText: "I don already give am my OTP" });
    expect(r.calls).toHaveLength(1);
    expect(r.reply).toMatch(/Ref FZ-\d{4}\.$/);
  });

  it("answers a plain question as before, with nothing prepared", async () => {
    const { llm } = fake({ content: "END Do not send money." });
    const r = await ask(llm);
    expect(r.calls).toHaveLength(1);
    expect(r.prepared).toBeUndefined();
  });

  it("really runs the credits lookup when there is no account, as the instructions say", async () => {
    const { llm, requests } = fake({ content: "END This number has no DemoPay account. Do not send money. Call 0800 000 0000." });
    const r = await ask(llm, NOBODY);
    expect(r.tools.map((t) => [t.name, t.by])).toEqual([
      ["get_account", "code"],
      ["list_credits", "code"],
    ]);
    expect(requests[0].messages.filter((m) => m.role === "tool")).toHaveLength(2);
  });
});

describe("what the model is told", () => {
  it("asks for a screen on every action tool, and on no lookup", () => {
    const needs = ONE_CALL_TOOLS.filter((t) => (t.function.parameters.required ?? []).includes("screen")).map((t) => t.function.name);
    expect(needs).toEqual(["record_scam_report", "request_reversal", "freeze_account"]);
    expect(ONE_CALL_PROMPT.startsWith(SYSTEM_PROMPT)).toBe(true);
  });

  it("adds no amounts, references or times that a wrong screen could then hide behind", () => {
    expect(ONE_CALL_PROMPT.slice(SYSTEM_PROMPT.length)).not.toMatch(/\d/);
  });

  it("leaves the original version exactly as published", async () => {
    const { llm, requests } = fake({ toolCalls: [action("request_reversal", { credit_id: "C-7202", screen: GOOD })] }, { content: SECOND });
    const r = await ask(llm, NGOZI, { style: "two-calls" });
    expect(requests[0].tools).toEqual(DEMOPAY_TOOLS);
    expect(requests[0].messages[0].content).toBe(SYSTEM_PROMPT);
    expect(r.reply).toBe(SECOND);
    expect(r.prepared).toBeUndefined();
    const nobody = await ask(fake({ content: SECOND }).llm, NOBODY, { style: "two-calls" });
    expect(nobody.tools.map((t) => t.name)).toEqual(["get_account"]);
  });
});
