// The help line's web handler: one traced phone request in, one screen out.
// Kept apart from server.ts so the tests can run exactly what the server runs.

import type { IncomingMessage, ServerResponse } from "node:http";
import { answerTurn, type LlmCaller } from "./lib/engine";
import { JOB_DEADLINE_MS } from "./lib/runtime";
import { MemoryStore, type Store } from "./lib/store";
import type { RunTurn } from "./lib/ussd";
import { respondToUssd } from "./lib/ussd-http";
import { costOf } from "./trace/prices";
import { tracePhoneRequest, traceTurn, type TestLabels } from "./trace/request";
import { VERSIONS, type VersionName } from "./versions";

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const header = (req: IncomingMessage, key: string) => {
  const v = req.headers[key];
  return typeof v === "string" ? v : undefined;
};

export function helpLine(opts: {
  version: VersionName;
  llm: LlmCaller;
  store?: Store;
  /** Test hook: send the holding screen after this long instead of 7.5 s. */
  holdAfterMs?: number;
  /** Our own record of every request and turn. Grading uses this, never Sentry. */
  log?: (entry: Record<string, unknown>) => void;
}) {
  const { model, style } = VERSIONS[opts.version];
  const store = opts.store ?? new MemoryStore();
  const log = opts.log ?? (() => {});
  // For the test caller: stop cleanly when the usage limit is reached, or if costs run away.
  let limitReached = false;
  let listCost = 0;

  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    if (req.method !== "POST") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ version: opts.version, limitReached, listCost }));
      return;
    }
    const arrived = performance.now();
    const body = await readBody(req);
    const session = new URLSearchParams(body).get("sessionId") ?? "unknown";
    // Labels from the test caller. They go to the logs and the trace, never to the agent.
    const labels: TestLabels = {
      version: opts.version,
      question: header(req, "x-test-question") ?? "none",
      round: Number(header(req, "x-test-round") ?? 0),
    };
    const testNow = header(req, "x-test-now");

    await tracePhoneRequest({ session, labels, arrived }, async (phone) => {
      const runTurn: RunTurn = (args) =>
        traceTurn(phone, args, (startedAt) =>
          answerTurn({ ...args, model, llm: opts.llm, deadlineMs: JOB_DEADLINE_MS, style }).then((turn) => {
            const readyMs = performance.now() - startedAt;
            for (const c of turn.calls) listCost += costOf(c.model, c.usage)?.total ?? 0;
            if (/HTTP 4(29|02)/.test(turn.reason ?? "")) limitReached = true;
            const { history: _history, ...rest } = turn;
            log({ at: "turn", ...labels, session, trace: phone.traceId, readyMs, held: phone.sentHold, ...rest });
            return turn;
          }),
        );
      const request = new Request(`http://127.0.0.1${req.url}`, {
        method: "POST",
        headers: { "content-type": header(req, "content-type") ?? "application/x-www-form-urlencoded" },
        body,
      });
      const response = await respondToUssd(request, {
        deps: {
          store,
          runTurn,
          // This server stays up, so the agent keeps working after a holding screen.
          waitUntil: (job) => void job.catch(() => undefined),
          now: testNow ? () => new Date(testNow) : undefined,
          holdAfterMs: opts.holdAfterMs,
        },
        log: (entry) => {
          phone.sent(String(entry.kind));
          log({ at: "request", ...labels, session, trace: phone.traceId, ...entry });
        },
      });
      const screen = await response.text();
      res.writeHead(response.status, Object.fromEntries(response.headers)).end(screen);
      return response.status;
    });
  };
}
