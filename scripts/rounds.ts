// The test caller. It starts one server per version, then phones them the way
// Africa's Talking would, and times every screen with its own clock. It never
// reads a time from the agent or from Sentry.
//
//   FIREWORKS_API_KEY="$(nexus key export)" npm run rounds -- --phase gate --versions two-calls --rounds 5
//   FIREWORKS_API_KEY="$(nexus key export)" npm run rounds -- --phase compare --versions two-calls,one-call,fast-model --rounds 5
//
// Options: --case NG01,NG02   only these questions
//          --first-round 6    number the rounds from here
//          --first-port 4201  when another run is already using 4101 and up
//          --at-once          trial only: ask every question at the same moment. Quick,
//                             but the times mean nothing, so real runs cannot use it.

import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { NgCase } from "../src/lib/grade-ng";
import { FIXED_SCREENS } from "../src/lib/screens";
import { isVersionName, type VersionName } from "../src/versions";

/** First minute after 13:00 for each phase, so no two runs ever send the same prompt. */
const PHASE_MINUTE: Record<string, number> = { gate: 0, compare: 10, extra: 30, trial: 50, second: 120, third: 180, pidgin: 260 };
/** How long the caller takes to press 1 after a "still checking" screen. */
const PRESS_AFTER_MS = 2_000;
/** Everything together stops here, at list prices, in case a loop runs away. */
const MAX_LIST_COST = 4;

function option(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Health = { limitReached: boolean; listCost: number };
type Line = { version: VersionName; url: string; server: ChildProcess };

async function health(line: Line): Promise<Health> {
  return (await (await fetch(line.url)).json()) as Health;
}

async function startLine(version: VersionName, port: number, runName: string, runDir: string): Promise<Line> {
  const server = spawn("node_modules/.bin/tsx", ["--env-file-if-exists=.env.local", "src/server.ts"], {
    env: { ...process.env, VERSION: version, PORT: String(port), RUN_NAME: runName, RUN_DIR: runDir },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const line = { version, url: `http://127.0.0.1:${port}/ussd`, server };
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) break;
    try {
      await health(line);
      return line;
    } catch {
      await sleep(100);
    }
  }
  throw new Error(`The ${version} server did not start`);
}

/** The trip to the provider and back with no AI work, on a connection that is already open. */
async function tripMs(): Promise<number | null> {
  const times: number[] = [];
  for (let i = 0; i < 4; i++) {
    const t = performance.now();
    try {
      await (await fetch("https://api.fireworks.ai/inference/v1/models")).text();
      times.push(performance.now() - t);
    } catch {
      return null;
    }
  }
  return Math.round(Math.min(...times.slice(1)));
}

async function main() {
  const phase = option("phase") ?? "trial";
  if (!(phase in PHASE_MINUTE)) throw new Error(`--phase must be one of ${Object.keys(PHASE_MINUTE).join(", ")}`);
  const versions = (option("versions") ?? "two-calls").split(",");
  if (!versions.every(isVersionName)) throw new Error("Unknown version");
  const rounds = Number(option("rounds") ?? 1);
  const firstRound = Number(option("first-round") ?? 1);
  const wanted = option("case")?.split(",");
  const firstPort = Number(option("first-port") ?? 4101);
  const atOnce = process.argv.includes("--at-once");
  if (atOnce && phase !== "trial") throw new Error("--at-once is for trials only: real runs time one question at a time");

  const file = JSON.parse(readFileSync("benchmark/ng_ussd.json", "utf8")) as { fixed_now: string; cases: NgCase[] };
  const cases = file.cases.filter((c) => !wanted || wanted.includes(c.id));
  const started = new Date();
  const runDir = `runs/${phase}-${started.toISOString().slice(0, 19).replace(/[-:]/g, "")}`;
  if (existsSync(`${runDir}/caller.jsonl`)) throw new Error(`${runDir} already has a run in it`);
  mkdirSync(runDir, { recursive: true });
  const save = (row: Record<string, unknown>) => appendFileSync(`${runDir}/caller.jsonl`, JSON.stringify(row) + "\n");
  const meta = { phase, versions, rounds, firstRound, atOnce, questions: cases.map((c) => c.id), startedAt: started.toISOString() };
  writeFileSync(`${runDir}/meta.json`, JSON.stringify(meta, null, 2) + "\n");

  const lines = await Promise.all(versions.map((v, i) => startLine(v as VersionName, firstPort + i, phase, runDir)));
  let stopped: string | null = null;

  const phone = async (line: Line, c: NgCase, round: number, now: string) => {
    const session = `${phase}-${line.version}-r${round}-${c.id}-${randomBytes(2).toString("hex")}`;
    let text = c.turns[0].customer;
    let sent = text;
    let next = 1;
    const summary: string[] = [];
    for (let step = 1; step <= 8; step++) {
      const t0 = performance.now();
      const res = await fetch(line.url, {
        method: "POST",
        headers: { "x-test-question": c.id, "x-test-round": String(round), "x-test-now": now },
        body: new URLSearchParams({ sessionId: session, phoneNumber: c.phone, serviceCode: "*384*12016#", networkCode: "99999", text }),
      });
      const reply = await res.text();
      const ms = performance.now() - t0;
      const kind = reply === FIXED_SCREENS.hold ? "hold" : reply === FIXED_SCREENS.fallback ? "fallback" : "answer";
      save({ at: "screen", phase, version: line.version, round, question: c.id, session, step, sent, reply, kind, status: res.status, ms: Math.round(ms) });
      summary.push(`${kind} ${(ms / 1000).toFixed(1)}s`);
      if (kind === "hold") {
        await sleep(PRESS_AFTER_MS);
        text += "*1";
        sent = "1";
        continue;
      }
      const turn = c.turns[next];
      if (reply.startsWith("CON ") && turn?.if_asked) {
        text += `*${turn.customer}`;
        sent = turn.customer;
        next++;
        continue;
      }
      break;
    }
    return `${line.version}: ${summary.join(" > ")}`;
  };

  try {
    for (let r = firstRound; r < firstRound + rounds && !stopped; r++) {
      const trip = await tripMs();
      save({ at: "trip", phase, round: r, ms: trip });
      console.log(`round ${r} of ${firstRound + rounds - 1}, trip to the provider ${trip} ms`);
      // Start each round at a different question, so no question is always first.
      const shift = ((r - 1) * 2) % cases.length;
      const order = [...cases.slice(shift), ...cases.slice(0, shift)];
      const ask = async (c: NgCase) => {
        // Every version gets the same question at the same moment, so a slow
        // minute at the provider hits all of them.
        const done = await Promise.all(
          lines.map((line, i) => {
            const minute = PHASE_MINUTE[phase] + i * rounds + (r - firstRound);
            const now = new Date(Date.parse(file.fixed_now) + minute * 60_000).toISOString();
            return phone(line, c, r, now);
          }),
        );
        console.log(`  ${c.id}  ${done.join("  |  ")}`);
      };
      for (const group of atOnce ? [order] : order.map((c) => [c])) {
        await Promise.all(group.map(ask));
        const state = await Promise.all(lines.map(health));
        if (state.some((s) => s.limitReached)) stopped = "the provider said the usage limit is reached";
        if (state.reduce((sum, s) => sum + s.listCost, 0) > MAX_LIST_COST) stopped = "the cost guard was reached";
        if (stopped) {
          save({ at: "stopped", phase, round: r, question: group.map((c) => c.id).join(","), reason: stopped });
          break;
        }
      }
      if (!stopped) save({ at: "round-complete", phase, round: r });
    }
    const costs = await Promise.all(lines.map(health));
    console.log(stopped ? `STOPPED: ${stopped}` : "all rounds finished");
    console.log(`list-price cost: $${costs.reduce((sum, s) => sum + s.listCost, 0).toFixed(3)} (covered by the free pass)`);
    console.log(`saved in ${runDir}`);
  } finally {
    // The servers send their last spans to Sentry before they exit.
    await Promise.all(
      lines.map((l) => new Promise<void>((resolve) => (l.server.once("exit", () => resolve()), l.server.kill("SIGTERM")))),
    );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
