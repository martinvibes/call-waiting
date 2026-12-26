// The page's hand-written numbers and its sample traces, checked against the recorded runs.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkSpans, readTrace } from "../src/check/echo";
import type { RecordedAnswer, Recordings } from "../src/report/recorded";

const { calls } = JSON.parse(readFileSync("site/public/calls.json", "utf8")) as Recordings;
const of = (version: string) => calls.filter((c) => c.version === version);
const answersOf = (version: string) => of(version).flatMap((c) => c.answers);
const modelCalls = (a: RecordedAnswer) => a.steps.filter((s) => s.kind === "model").length;

describe("the numbers written on the page", () => {
  const page = readFileSync("site/index.html", "utf8").replace(/\s+/g, " ");
  const over = (version: string, s: number) => answersOf(version).filter((a) => a.ready! > s).length;
  const price = (version: string) => {
    const list = answersOf(version);
    return (list.reduce((n, a) => n + a.steps.reduce((m, s) => m + (s.cost ?? 0), 0), 0) / list.length).toFixed(4);
  };

  it("come from the recorded calls", () => {
    expect(page).toContain(`The AI was right in ${of("two-calls").filter((c) => c.correct).length} of ${of("two-calls").length} calls`);
    expect(page).toContain(`${over("two-calls", 7.5)} of its ${answersOf("two-calls").length} answers were not ready in time`);
    expect(page).toContain(`$${price("one-call")} instead of $${price("two-calls")}`);
    expect([over("two-calls", 10), over("one-call", 10)]).toEqual([5, 5]);
    expect(page).toContain("both versions had 5 answers in 120 that took over 10 seconds");
  });

  it("the fix never calls the AI twice, and before it every action did", () => {
    expect(answersOf("one-call").every((a) => modelCalls(a) === 1)).toBe(true);
    const acted = answersOf("two-calls").filter((a) => a.steps.some((s) => s.kind === "action"));
    expect(acted).toHaveLength(59);
    expect(acted.every((a) => modelCalls(a) === 2)).toBe(true);
  });
});

describe("the sample traces in the checker box", () => {
  const file = (name: string) => readFileSync(`site/public/traces/${name}.json`, "utf8");
  const sample = (name: string) => checkSpans(readTrace(JSON.parse(file(name)))).calls;

  it("our help line, before: the second call only copied the reference and the hours", () => {
    const found = sample("slow");
    expect(found.map((c) => c.verdict)).toEqual(["first", "echo"]);
    expect(found[1].copied.map((c) => c.value)).toEqual(["RV-1572", "24"]);
  });

  it("our help line, after: one call, nothing to remove", () => {
    expect(sample("fixed").map((c) => c.verdict)).toEqual(["first"]);
  });

  it("a lookup that found nothing: the second call had nothing new to say", () => {
    expect(sample("repeat").map((c) => c.verdict)).toEqual(["first", "repeat"]);
  });

  it("an ordinary agent, recorded by Sentry's own integration: one wasted call among useful ones", () => {
    const found = sample("shop");
    expect(found.map((c) => c.verdict)).toEqual(["first", "needed", "echo", "first", "needed", "first", "needed"]);
    expect(found[2].copied.map((c) => c.value).sort()).toEqual(["5", "RF-20417"]);
  });

  it("hold nothing about the computer they were recorded on", () => {
    for (const name of ["slow", "fixed", "repeat", "shop"]) expect(file(name)).not.toMatch(/server_name|server\.address|user\.|\/Users\/|\.local\b/);
  });
});
