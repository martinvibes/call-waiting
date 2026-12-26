// Runs the real server code with a made-up model and a made-up Sentry, and looks
// at the exact bytes that would have left the laptop.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import * as Sentry from "@sentry/node";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { helpLine } from "../src/help-line";
import type { LlmCaller } from "../src/lib/engine";
import type { ModelCall } from "../src/lib/fireworks";
import { startSentry } from "../src/trace/sentry";

const PIN = "7391";
const HOLD_MS = 120;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type SentSpan = { span_id: string; parent_span_id?: string; trace_id: string; name: string; start_timestamp: number; end_timestamp: number; status: string; attributes: Record<string, { value: unknown }> };
const sentBodies: string[] = [];

/** Every span in everything sent so far. An envelope is JSON, one document per line. */
function sentSpans(): SentSpan[] {
  return sentBodies.flatMap((body) =>
    body
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as { items?: SentSpan[] })
      .flatMap((doc) => (Array.isArray(doc.items) ? doc.items.filter((s) => s.span_id && s.name) : [])),
  );
}

/** Ids, times and sizes are random digits: any 4-digit PIN turns up in them by chance about once in 100 runs. */
const RANDOM = /^(trace_id|span_id|parent_span_id|event_id|sentry\.segment\.id|sample_rand|start_timestamp|end_timestamp|timestamp|sent_at|app\.memory)$/;
/** Everything sent, without those. */
const sentWords = () =>
  sentBodies
    .flatMap((body) => body.split("\n").filter(Boolean))
    .map((line) => JSON.stringify(JSON.parse(line), (key, value) => (RANDOM.test(key) ? undefined : value)))
    .join("\n");

const usage = { promptTokens: 1000, completionTokens: 50, reasoningTokens: 20, cachedTokens: 0 };
const reply = (over: Partial<ModelCall>): ModelCall => ({
  content: "", reasoning: "", toolCalls: [], servedModel: "kimi-k3p1-pro", usage, finishReason: "stop", ttftMs: 1, totalMs: 1, model: "accounts/fireworks/models/kimi-k3p1-pro", ...over,
});

/** Freezes the account, then writes the screen. The second call is slow, like the real ones. */
const model: LlmCaller = async (req) => {
  const used = req.messages.find((m) => m.role === "tool" && m.content.includes("FZ-"));
  if (!used) return reply({ finishReason: "tool_calls", toolCalls: [{ id: "c1", type: "function", function: { name: "freeze_account", arguments: "{}" } }] });
  await sleep(HOLD_MS * 2.5);
  const reference = /FZ-\d+/.exec(String(used.content))![0];
  return reply({ content: `END Your account is locked to protect your money. Call 0800 000 0000. Ref ${reference}. Never share your PIN or code.` });
};

let server: Server;
let url: string;
const logged: Record<string, unknown>[] = [];

beforeAll(async () => {
  startSentry({
    dsn: "https://public@example.invalid/1",
    release: "test",
    environment: "test",
    transport: (options) =>
      Sentry.createTransport(options, async (request) => {
        sentBodies.push(typeof request.body === "string" ? request.body : new TextDecoder().decode(request.body));
        return { statusCode: 200 };
      }),
  });
  server = createServer(helpLine({ version: "two-calls", llm: model, holdAfterMs: HOLD_MS, log: (e) => logged.push(e) }));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/ussd`;
});
afterAll(async () => {
  server.close();
  await Sentry.close(1000);
});

const dial = async (session: string, text: string) =>
  (await fetch(url, { method: "POST", body: new URLSearchParams({ sessionId: session, phoneNumber: "+2348010000006", serviceCode: "*384*12016#", text }) })).text();

describe("a late answer, with a PIN in the caller's words", () => {
  let spans: SentSpan[];
  const named = (name: string) => spans.filter((s) => s.name.startsWith(name));

  beforeAll(async () => {
    const words = `my pin is ${PIN} check my balance`;
    expect(await dial("late-1", words)).toMatch(/^CON Still checking/);
    await sleep(HOLD_MS / 2);
    expect(await dial("late-1", `${words}*1`)).toMatch(/^(CON Still checking|END Your account is locked)/);
    await sleep(HOLD_MS * 2);
    await Sentry.flush(2000);
    spans = sentSpans();
  });

  it("keeps everything the caller waited for in one trace", () => {
    expect(new Set(spans.map((s) => s.trace_id)).size).toBe(1);
    expect(named("POST /ussd")).toHaveLength(2);
    expect(named("invoke_agent")).toHaveLength(1);
    expect(named("chat")).toHaveLength(2);
    expect(named("execute_tool").map((s) => s.name)).toEqual(["execute_tool get_account", "execute_tool list_credits", "execute_tool freeze_account"]);
  });

  it("keeps recording after the holding screen has been sent", () => {
    const [first, press1] = named("POST /ussd");
    const [agent] = named("invoke_agent");
    const second = named("chat")[1];
    expect(first.attributes["ussd.screen_sent"].value).toBe("hold");
    expect(agent.parent_span_id).toBe(first.span_id);
    expect(agent.end_timestamp).toBeGreaterThan(first.end_timestamp);
    expect(second.parent_span_id).toBe(agent.span_id);
    expect(second.end_timestamp).toBeGreaterThan(first.end_timestamp);
    expect(press1.attributes["ussd.waiting_for_answer"].value).toBe(true);
    expect(agent.attributes).toMatchObject({ "ussd.outcome": { value: "held" }, "agent.extra_calls": { value: "after_action" }, "agent.model_calls": { value: 2 } });
  });

  it("puts tokens, cost and the reason on every model call", () => {
    for (const [i, call] of named("chat").entries()) {
      expect(call.attributes["agent.call.reason"].value).toBe(["first", "after_action"][i]);
      expect(call.attributes["gen_ai.usage.input_tokens"].value).toBe(1000);
      expect(call.attributes["gen_ai.cost.total_tokens"].value).toBeCloseTo((1000 * 2 + 50 * 10) / 1_000_000, 9);
    }
  });

  it("never sends the PIN or the caller's raw form", () => {
    const everything = sentBodies.join("\n");
    expect(everything).toContain("my pin is [hidden] check my balance");
    expect(sentWords()).toContain("my pin is [hidden] check my balance");
    expect(sentWords()).not.toContain(PIN);
    expect(everything).not.toContain("+2348010000006");
    expect(everything).not.toContain("%2B2348010000006");
  });

  it("does not write the PIN to our own log either", () => {
    expect(JSON.stringify(logged)).not.toContain(PIN);
  });
});
