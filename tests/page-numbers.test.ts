// The page's hand-written numbers and its sample traces, checked against the recorded runs.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkSpans, readTrace } from "../src/check/echo";
import type { RecordedAnswer, Recordings } from "../src/report/recorded";
import { readRun } from "../src/report/runs";

const { calls } = JSON.parse(readFileSync("site/public/calls.json", "utf8")) as Recordings;
const of = (version: string) => calls.filter((c) => c.version === version);
const answersOf = (version: string) => of(version).flatMap((c) => c.answers);
const modelCalls = (a: RecordedAnswer) => a.steps.filter((s) => s.kind === "model").length;

describe("the numbers written on the page", () => {
  const page = readFileSync("site/index.html", "utf8").replace(/\s+/g, " ");
  const late = (version: string, s: number) => answersOf(version).filter((a) => a.ready > s);
  const price = (version: string) => {
    const list = answersOf(version);
    return (list.reduce((n, a) => n + a.steps.reduce((m, s) => m + (s.cost ?? 0), 0), 0) / list.length).toFixed(4);
  };

  it("come from the recorded calls", () => {
    const right = (version: string) => `${of(version).filter((c) => c.correct).length} of ${of(version).length}`;
    expect([right("one-call"), right("one-call-low")]).toEqual([right("two-calls"), right("two-calls")]);
    expect(page).toContain(`The AI was right in ${right("two-calls")} calls, before and after`);
    expect(page).toContain(`$${price("one-call-low")} instead of $${price("two-calls")}`);
    expect(readFileSync("site/src/race.ts", "utf8")).toContain(`one of the ${late("two-calls", 7.5).length} that came too late`);
    expect(late("one-call-low", 7.5)).toHaveLength(1);
  });

  it("the last late one is the call the page names: our own check refused two good screens", () => {
    const [last] = late("one-call-low", 7.5);
    expect(of("one-call-low").find((c) => c.answers.includes(last))).toMatchObject({ question: "NG05", round: 29 });
    expect(last.steps.find((s) => s.refused)?.refused).toMatch(/No ever share your PIN or code/);
    expect(modelCalls(last)).toBe(3);
    expect(page).toContain(`the caller waited ${last.ready.toFixed(1)} seconds`);
  });

  it("the old check refused good answers and the new one none (step 5)", () => {
    const { turns } = readRun("runs/pidgin-20261226T093430");
    const refused = (version: string) => {
      const mine = turns.filter((t) => t.version === version);
      return `${mine.filter((t) => t.prepared?.used === false).length} of ${mine.length}`;
    };
    expect(page).toContain(`Old check: ${refused("one-call-low")} good answers refused`);
    expect(page).toContain(`Now it knows Pidgin: ${refused("one-call-pidgin")}`);
  });

  it("what we could not fix, and what did not work (steps 3 and 4)", () => {
    const second = readRun("runs/second-20261226T085953");
    const stuck = second.turns.filter((t) => t.question === "NG04" && t.round === 14).map((t) => Math.round(t.readyMs / 1000));
    expect(stuck).toHaveLength(4);
    expect(page).toContain(`waited ${Math.min(...stuck)} to ${Math.max(...stuck)} seconds, whichever version answered`);
    const tries = [second, readRun("runs/third-20261226T091729"), readRun("runs/third-20261226T092617")]
      .flatMap((r) => r.turns.filter((t) => t.version === "one-call-quick"))
      .flatMap((t) => t.calls.filter((c) => c.reason === "second_try"));
    expect(page).toContain(`won only ${tries.filter((c) => !c.stopped).length} of ${tries.length} races`);
  });

  it("the fix calls the AI once unless our own check refuses, and before it every action took two calls", () => {
    expect(answersOf("one-call").every((a) => modelCalls(a) === 1)).toBe(true);
    expect(answersOf("one-call-low").filter((a) => modelCalls(a) !== 1)).toHaveLength(1);
    const acted = answersOf("two-calls").filter((a) => a.steps.some((s) => s.kind === "action"));
    expect(acted).toHaveLength(54);
    expect(acted.every((a) => modelCalls(a) >= 2)).toBe(true);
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
    for (const name of ["slow", "fixed", "repeat", "shop"]) expect(file(name)).not.toMatch(/server_name|server\.address|"user\.|\/Users\/|\.local\b/);
  });
});
