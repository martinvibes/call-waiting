// The two outer spans: the phone request, and the agent run inside it.
//
// The network gets a reply within 9 seconds whatever happens, so a request can
// end while the agent is still working. The agent span keeps running and stays in
// the same trace. When the caller presses 1 to see the answer, that request joins
// the trace too, so one trace shows everything the caller waited for.

import * as Sentry from "@sentry/node";
import type { TurnResult } from "../lib/engine";
import { redactSecrets } from "../lib/redact";
import { HOLD_AFTER_MS } from "../lib/ussd";
import { AGENT_NAME } from "./spans";

export type TestLabels = { version: string; question: string; round: number };

/** The time a basic phone network allows for one screen. */
export const NETWORK_LIMIT_MS = 10_000;

export class PhoneRequest {
  sentHold = false;
  kind = "none";
  constructor(
    readonly session: string,
    readonly labels: TestLabels,
    readonly arrived: number,
    readonly traceId: string | undefined,
  ) {}
  /** Called with the kind of screen that was sent. */
  sent(kind: string): void {
    this.kind = kind;
    if (kind === "hold") this.sentHold = true;
  }
}

// Trace of the run a caller is still waiting for, by phone session.
const waiting = new Map<string, string>();

export function tracePhoneRequest(
  req: { session: string; text: string; labels: TestLabels; arrived: number },
  handle: (phone: PhoneRequest) => Promise<number>,
): Promise<void> {
  const sentryTrace = waiting.get(req.session);
  return Sentry.withIsolationScope(() =>
    Sentry.continueTrace({ sentryTrace, baggage: undefined }, () => {
      Sentry.setConversationId(req.session);
      return Sentry.startSpan(
        {
          op: "http.server",
          name: "POST /ussd",
          forceTransaction: true,
          attributes: {
            "http.request.method": "POST",
            "url.path": "/ussd",
            "ussd.waiting_for_answer": Boolean(sentryTrace),
            "test.version": req.labels.version,
            "test.question": req.labels.question,
            "test.round": req.labels.round,
          },
        },
        async (span) => {
          const phone = new PhoneRequest(req.session, req.labels, req.arrived, span.spanContext().traceId);
          const status = await handle(phone);
          span.setAttributes({ "http.response.status_code": status, "ussd.screen_sent": phone.kind });
          if (phone.kind === "hold") waiting.set(req.session, Sentry.spanToTraceHeader(span));
          else waiting.delete(req.session);
        },
      );
    }),
  );
}

/** One agent run: from the caller's words to a checked screen. */
export function traceTurn(
  phone: PhoneRequest,
  turn: { userText: string },
  run: (startedAt: number) => Promise<TurnResult>,
): Promise<TurnResult> {
  // Only the redacted words may leave this process.
  const words = redactSecrets(turn.userText).text;
  return Sentry.startSpan(
    {
      op: "gen_ai.invoke_agent",
      name: `invoke_agent ${AGENT_NAME}`,
      attributes: {
        "gen_ai.operation.name": "invoke_agent",
        "gen_ai.agent.name": AGENT_NAME,
        "gen_ai.input.messages": JSON.stringify([{ role: "user", parts: [{ type: "text", content: words }] }]),
        "test.version": phone.labels.version,
        "test.question": phone.labels.question,
        "test.round": phone.labels.round,
      },
    },
    async (span) => {
      const result = await run(phone.arrived);
      const readyMs = performance.now() - phone.arrived;
      const extra = result.calls.slice(1).map((c) => c.reason);
      span.setAttributes({
        "gen_ai.output.messages": JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: result.reply }] }]),
        "ussd.outcome": result.outcome === "fallback" ? "fallback" : phone.sentHold ? "held" : "first_screen",
        "ussd.ready_seconds": Math.round(readyMs) / 1000,
        "ussd.missed_first_screen": readyMs > HOLD_AFTER_MS,
        "ussd.missed_network_limit": readyMs > NETWORK_LIMIT_MS,
        "agent.model_calls": result.calls.length,
        "agent.extra_calls": extra.join(",") || "none",
        "agent.prepared_screen": result.prepared ? (result.prepared.used ? "used" : (result.prepared.why ?? "not used")) : "none",
      });
      if (result.outcome === "fallback") {
        span.setAttribute("error.type", "fallback");
        span.setStatus({ code: 2, message: result.reason ?? "fallback" });
      }
      return result;
    },
  );
}
