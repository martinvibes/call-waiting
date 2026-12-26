// The agent's Sentry spans, made by hand because the agent talks to Fireworks
// with its own small client, which Sentry's automatic tracing cannot see.
//
//   POST /ussd                         one phone screen
//   └─ invoke_agent DemoPay help line  one question
//      ├─ execute_tool list_credits
//      ├─ chat kimi-k3p1-pro           one model call
//      └─ ...
//
// Without Sentry.init (tests, or no DSN) every wrapper here just runs its function.

import * as Sentry from "@sentry/node";
import type { ChatMessage, ChatRequest, ModelCall } from "../lib/fireworks";
import { Outrun, type Stuck } from "../lib/second-try";
import { costOf, shortModelName } from "./prices";

export const AGENT_NAME = "DemoPay help line";

/** Why the agent called the model. Everything except "first" is an extra wait for the caller. */
export type CallReason = "first" | "after_action" | "after_lookup" | "after_refusal" | "rewrite" | "second_try";

type Part =
  | { type: "text" | "reasoning"; content: string }
  | { type: "tool_call"; id: string; name: string; arguments: unknown }
  | { type: "tool_call_response"; id: string; name?: string; content: string };

function parsed(json: string): unknown {
  try {
    return JSON.parse(json || "{}");
  } catch {
    return json;
  }
}

/** Our chat history in the shape Sentry's docs ask for. The system prompt travels separately. */
export function toSentryMessages(messages: ChatMessage[]): { role: string; parts: Part[] }[] {
  const toolNames = new Map<string, string>();
  return messages
    .filter((m) => m.role !== "system")
    .map((m) => {
      if (m.role === "tool") {
        return {
          role: "tool",
          parts: [{ type: "tool_call_response", id: m.tool_call_id, name: toolNames.get(m.tool_call_id), content: m.content }],
        };
      }
      if (m.role === "assistant") {
        const parts: Part[] = [];
        if (m.reasoning_content) parts.push({ type: "reasoning", content: m.reasoning_content });
        if (m.content) parts.push({ type: "text", content: m.content });
        for (const c of m.tool_calls ?? []) {
          toolNames.set(c.id, c.function.name);
          parts.push({ type: "tool_call", id: c.id, name: c.function.name, arguments: parsed(c.function.arguments) });
        }
        return { role: "assistant", parts };
      }
      return { role: "user", parts: [{ type: "text", content: m.content }] };
    });
}

/** One model call: tokens, cost, time to the first token, and why it was made. */
export function traceChat(
  req: ChatRequest,
  why: { index: number; reason: CallReason; stuck?: Stuck | null },
  call: () => Promise<ModelCall>,
): Promise<ModelCall> {
  const model = shortModelName(req.model);
  const system = req.messages.find((m) => m.role === "system")?.content;
  return Sentry.startSpan(
    {
      op: "gen_ai.chat",
      name: `chat ${model}`,
      attributes: {
        "gen_ai.operation.name": "chat",
        "gen_ai.provider.name": "fireworks",
        "gen_ai.request.model": model,
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.request.max_tokens": req.maxTokens,
        "gen_ai.request.temperature": req.temperature,
        "gen_ai.system_instructions": system,
        "gen_ai.tool.definitions": JSON.stringify(req.tools ?? []),
        "gen_ai.input.messages": JSON.stringify(toSentryMessages(req.messages)),
        "agent.call.index": why.index,
        "agent.call.reason": why.reason,
        ...(req.reasoningEffort ? { "gen_ai.request.reasoning.effort": req.reasoningEffort } : {}),
        ...(why.stuck ? { "agent.call.first_try_was": why.stuck } : {}),
      },
    },
    async (span) => {
      const result = await call().catch((err) => {
        // Stopped on purpose is not a failure, so it must not count as one.
        if (req.signal?.reason instanceof Outrun) {
          span.setAttribute("agent.call.stopped", "the other try answered first");
          span.setStatus({ code: 2, message: "cancelled" });
        }
        throw err;
      });
      const cost = costOf(req.model, result.usage);
      span.setAttributes({
        "gen_ai.response.model": shortModelName(result.servedModel || req.model),
        "gen_ai.response.streaming": true,
        "gen_ai.response.finish_reasons": JSON.stringify([result.finishReason]),
        "gen_ai.output.messages": JSON.stringify(
          toSentryMessages([
            { role: "assistant", content: result.content, reasoning_content: result.reasoning, tool_calls: result.toolCalls },
          ]),
        ),
      });
      if (result.ttftMs !== null) span.setAttribute("gen_ai.response.time_to_first_chunk", result.ttftMs / 1000);
      if (result.usage) {
        span.setAttributes({
          "gen_ai.usage.input_tokens": result.usage.promptTokens,
          "gen_ai.usage.cache_read.input_tokens": result.usage.cachedTokens,
          "gen_ai.usage.output_tokens": result.usage.completionTokens,
          "gen_ai.usage.reasoning.output_tokens": result.usage.reasoningTokens,
          "gen_ai.usage.total_tokens": result.usage.promptTokens + result.usage.completionTokens,
        });
      }
      if (cost) {
        span.setAttributes({
          "gen_ai.cost.total_tokens": cost.total,
          "gen_ai.cost.input_tokens": cost.input,
          "gen_ai.cost.cache_read.input_tokens": cost.cached,
          "gen_ai.cost.output_tokens": cost.output,
          "gen_ai.cost.reasoning.output_tokens": cost.reasoning,
        });
      }
      return result;
    },
  );
}

/** One tool run. The wallet's tools never throw, so a returned { error } is marked by hand. */
export function traceTool(
  tool: { id: string; name: string; args: Record<string, unknown>; by: "code" | "model" },
  run: () => Record<string, unknown>,
): Record<string, unknown> {
  return Sentry.startSpan(
    {
      op: "gen_ai.execute_tool",
      name: `execute_tool ${tool.name}`,
      attributes: {
        "gen_ai.operation.name": "execute_tool",
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.tool.name": tool.name,
        "gen_ai.tool.type": "function",
        "gen_ai.tool.call.id": tool.id,
        "gen_ai.tool.call.arguments": JSON.stringify(tool.args),
        "agent.tool.started_by": tool.by,
      },
    },
    (span) => {
      const result = run();
      span.setAttribute("gen_ai.tool.call.result", JSON.stringify(result));
      if (result.error) {
        span.setAttribute("error.type", "tool_refused");
        span.setStatus({ code: 2, message: "tool_refused" });
      }
      return result;
    },
  );
}
