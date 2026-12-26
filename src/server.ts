// One version of the help line, listening for Africa's Talking's POSTs.
//
//   VERSION=two-calls PORT=4101 RUN_DIR=runs/try FIREWORKS_API_KEY=... npm run serve

import { appendFileSync, mkdirSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import * as Sentry from "@sentry/node";
import { answerTurn } from "./lib/engine";
import { JOB_DEADLINE_MS, fireworksCaller } from "./lib/runtime";
import { MemoryStore } from "./lib/store";
import type { RunTurn } from "./lib/ussd";
import { respondToUssd } from "./lib/ussd-http";
import { costOf } from "./trace/prices";
import { startSentry } from "./trace/sentry";
import { tracePhoneRequest, traceTurn, type TestLabels } from "./trace/request";
import { VERSIONS, isVersionName } from "./versions";

const name = process.env.VERSION ?? "";
if (!isVersionName(name)) throw new Error(`VERSION must be one of: ${Object.keys(VERSIONS).join(", ")}`);
const version = VERSIONS[name];
const port = Number(process.env.PORT ?? 4100);
const apiKey = process.env.FIREWORKS_API_KEY ?? "";
if (!apiKey) throw new Error('Set the key first: FIREWORKS_API_KEY="$(nexus key export)"');

startSentry({
  dsn: process.env.SENTRY_DSN,
  release: `demopay-help-line@${name}`,
  environment: process.env.RUN_NAME ?? "local",
});

// Our own record of every request and turn. Grading uses this, never Sentry.
const runDir = process.env.RUN_DIR;
if (runDir) mkdirSync(runDir, { recursive: true });
const log = (entry: Record<string, unknown>) => {
  if (runDir) appendFileSync(`${runDir}/server-${name}.jsonl`, JSON.stringify({ loggedAt: new Date().toISOString(), version: name, ...entry }) + "\n");
};

// For the test caller: stop cleanly when the usage limit is reached, or if costs run away.
let limitReached = false;
let listCost = 0;

const store = new MemoryStore();
const llm = fireworksCaller(apiKey);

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

const server = createServer(async (req, res) => {
  if (req.method !== "POST") {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ version: name, limitReached, listCost }));
    return;
  }
  const arrived = performance.now();
  const body = await readBody(req);
  const form = new URLSearchParams(body);
  // Labels from the test caller. They go to the logs and the trace, never to the agent.
  const labels: TestLabels = {
    version: name,
    question: header(req, "x-test-question") ?? "none",
    round: Number(header(req, "x-test-round") ?? 0),
  };
  const testNow = header(req, "x-test-now");
  const session = form.get("sessionId") ?? "unknown";

  await tracePhoneRequest({ session, text: form.get("text") ?? "", labels, arrived }, async (phone) => {
    const runTurn: RunTurn = (args) =>
      traceTurn(phone, args, (startedAt) =>
        answerTurn({ ...args, model: version.model, llm, deadlineMs: JOB_DEADLINE_MS, style: version.style }).then((turn) => {
          const readyMs = performance.now() - startedAt;
          for (const c of turn.calls) listCost += costOf(c.model, c.usage)?.total ?? 0;
          if (/HTTP 4(29|02)/.test(turn.reason ?? "")) limitReached = true;
          const { history: _history, ...rest } = turn;
          log({ at: "turn", ...labels, session, trace: phone.traceId, readyMs, held: phone.sentHold, ...rest });
          return turn;
        }),
      );
    const request = new Request(`http://127.0.0.1:${port}${req.url}`, {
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
});

server.listen(port, "127.0.0.1", () => console.log(`${name} on http://127.0.0.1:${port}/ussd`));

async function stop() {
  server.close();
  await Sentry.flush(10_000);
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
