// One version of the help line, listening for Africa's Talking's POSTs.
//
//   VERSION=two-calls PORT=4101 RUN_DIR=runs/try FIREWORKS_API_KEY=... npm run serve

import { appendFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:http";
import * as Sentry from "@sentry/node";
import { helpLine } from "./help-line";
import { fireworksCaller } from "./lib/runtime";
import { startSentry } from "./trace/sentry";
import { VERSIONS, isVersionName } from "./versions";

const name = process.env.VERSION ?? "";
if (!isVersionName(name)) throw new Error(`VERSION must be one of: ${Object.keys(VERSIONS).join(", ")}`);
const port = Number(process.env.PORT ?? 4100);
const apiKey = process.env.FIREWORKS_API_KEY ?? "";
if (!apiKey) throw new Error('Set the key first: FIREWORKS_API_KEY="$(nexus key export)"');

startSentry({
  dsn: process.env.SENTRY_DSN,
  release: `demopay-help-line@${name}`,
  environment: process.env.RUN_NAME ?? "local",
});

const runDir = process.env.RUN_DIR;
if (runDir) mkdirSync(runDir, { recursive: true });
const log = (entry: Record<string, unknown>) => {
  if (runDir) appendFileSync(`${runDir}/server-${name}.jsonl`, JSON.stringify({ loggedAt: new Date().toISOString(), version: name, ...entry }) + "\n");
};

const server = createServer(helpLine({ version: name, llm: fireworksCaller(apiKey), log }));
server.listen(port, "127.0.0.1", () => console.log(`${name} on http://127.0.0.1:${port}/ussd`));

async function stop() {
  server.close();
  await Sentry.flush(10_000);
  process.exit(0);
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
