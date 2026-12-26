// Reads the saved runs. Only complete rounds count: in a round that was cut short,
// not every version got every question, so comparing them would not be fair.
// Both the report and the web page read the runs through here.

import { existsSync, readFileSync, readdirSync } from "node:fs";
import type { Step } from "../lib/engine";
import type { CallerRow, TurnRow } from "./score";

export type LoggedTurn = TurnRow & { steps: Step[] };

export type Run = {
  dir: string;
  /** The rounds that count. */
  rounds: number[];
  /** Rounds that were started and never finished. They are saved, but not counted. */
  unfinished: number[];
  stopped: { round: number; question: string; reason: string }[];
  /** The time a call to the provider needs just to get there and back, in milliseconds. */
  trips: number[];
  caller: CallerRow[];
  turns: LoggedTurn[];
};

type Row = Record<string, unknown> & { at: string; round: number };
const readRows = (file: string) => readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as Row);

export function readRun(dir: string): Run {
  if (!existsSync(`${dir}/caller.jsonl`)) throw new Error(`${dir} has no caller.jsonl`);
  const log = readRows(`${dir}/caller.jsonl`);
  const server = readdirSync(dir).filter((f) => f.startsWith("server-")).sort().flatMap((f) => readRows(`${dir}/${f}`));
  const rounds = log.filter((r) => r.at === "round-complete").map((r) => r.round);
  const counts = (r: Row) => rounds.includes(r.round);
  const screens = log.filter((r) => r.at === "screen");
  return {
    dir,
    rounds,
    unfinished: [...new Set(screens.filter((r) => !counts(r)).map((r) => r.round))],
    stopped: log.filter((r) => r.at === "stopped") as unknown as Run["stopped"],
    trips: log.filter((r) => r.at === "trip").map((r) => r.ms as number),
    caller: screens.filter(counts) as unknown as CallerRow[],
    turns: server.filter((r) => r.at === "turn" && counts(r)) as unknown as LoggedTurn[],
  };
}
