import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { readRun } from "../src/report/runs";

const dir = mkdtempSync(join(tmpdir(), "run-"));
afterAll(() => rmSync(dir, { recursive: true }));
const lines = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";

describe("reading a saved run", () => {
  writeFileSync(
    `${dir}/caller.jsonl`,
    lines([
      { at: "trip", round: 21, ms: 180 },
      { at: "screen", round: 21, question: "NG01", session: "a" },
      { at: "round-complete", round: 21 },
      { at: "screen", round: 22, question: "NG01", session: "b" },
      { at: "stopped", round: 22, question: "NG02", reason: "usage limit" },
    ]),
  );
  writeFileSync(`${dir}/server-two-calls.jsonl`, lines([{ at: "turn", round: 21, session: "a" }, { at: "turn", round: 22, session: "b" }]));
  const run = readRun(dir);

  it("counts only the rounds that were finished", () => {
    expect(run.rounds).toEqual([21]);
    expect(run.caller.map((r) => r.session)).toEqual(["a"]);
    expect(run.turns.map((t) => t.session)).toEqual(["a"]);
  });

  it("still says which round was cut short, and why", () => {
    expect(run.unfinished).toEqual([22]);
    expect(run.stopped).toMatchObject([{ round: 22, question: "NG02", reason: "usage limit" }]);
  });

  it("does not take a folder without a run in it", () => {
    expect(() => readRun(`${dir}/nothing`)).toThrow("has no caller.jsonl");
  });
});
