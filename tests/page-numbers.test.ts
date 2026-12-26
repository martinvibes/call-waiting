// The hand-written numbers and links of both pages, and the sample traces, checked against the recorded runs.

import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checkSpans, readTrace } from "../src/check/echo";
import type { RecordedAnswer, Recordings } from "../src/report/recorded";
import { readRun } from "../src/report/runs";
import { percentile } from "../src/report/score";

const { calls } = JSON.parse(readFileSync("site/public/calls.json", "utf8")) as Recordings;
const of = (version: string) => calls.filter((c) => c.version === version);
const answersOf = (version: string) => of(version).flatMap((c) => c.answers);
const modelCalls = (a: RecordedAnswer) => a.steps.filter((s) => s.kind === "model").length;

const html = { home: readFileSync("site/index.html", "utf8"), docs: readFileSync("site/docs/index.html", "utf8") };
const words = (page: string) => page.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/ ([.,:])/g, "$1");
const [home, docs] = [words(html.home), words(html.docs)];

/** The cells of every row with this name in the tables of the docs page. */
const rows = (name: string) =>
  [...html.docs.matchAll(new RegExp(`<th scope="row">${name}</th>(.*?)</tr>`, "g"))].map((row) => [...row[1].matchAll(/<td>(.*?)<\/td>/g)].map((m) => m[1]));

/** The two bars under one of the three findings on the main page. */
const bars = (name: string) => {
  const part = html.home.split(`<p>${name}</p>`)[1]?.split("</div>")[0] ?? "";
  return [...part.matchAll(/--n: ([\d.]+)"><\/i><b>([\d.]+)/g)].map((m) => ({ long: Number(m[1]), n: Number(m[2]) }));
};

const late = (version: string, s: number) => answersOf(version).filter((a) => a.ready > s);
const ready = (version: string) => answersOf(version).map((a) => a.ready);
const right = (version: string) => `${of(version).filter((c) => c.correct).length} of ${of(version).length}`;
const price = (version: string) => {
  const list = answersOf(version);
  return (list.reduce((n, a) => n + a.steps.reduce((m, s) => m + (s.cost ?? 0), 0), 0) / list.length).toFixed(4);
};

const pidgin = readRun("runs/pidgin-20261226T093430").turns;
const withCheck = (version: string) => pidgin.filter((t) => t.version === version);
const refused = (version: string) => withCheck(version).filter((t) => t.prepared?.used === false).length;

describe("the numbers written on the two pages", () => {
  it("come from the recorded calls", () => {
    expect([right("one-call"), right("one-call-low")]).toEqual([right("two-calls"), right("two-calls")]);
    expect(home).toContain(`right in ${right("two-calls")} test calls, but ${late("two-calls", 7.5).length} of its ${answersOf("two-calls").length} answers came too late`);
    expect(home).toContain(`The AI was right in ${right("two-calls")} calls, before and after`);
    expect(home).toContain(`$${price("one-call-low")} instead of $${price("two-calls")}`);
    expect(readFileSync("site/src/race.ts", "utf8")).toContain(`one of the ${late("two-calls", 7.5).length} that came too late`);
    expect(late("one-call-low", 7.5)).toHaveLength(1);
  });

  it("the results table of the first two fixes", () => {
    const three = (cell: (version: string) => string) => ["two-calls", "one-call", "one-call-low"].map(cell);
    const share = (version: string, s: number) => `${late(version, s).length} of ${ready(version).length}`;
    expect(rows("Late: not ready by 7.5 s")[0]).toEqual(three((v) => share(v, 7.5)));
    expect(rows("Not ready by 10 s")[0]).toEqual(three((v) => share(v, 10)));
    expect(rows("Questions right")[0]).toEqual(three(right));
    expect(rows("Half were ready within")[0]).toEqual(three((v) => `${percentile(ready(v), 0.5).toFixed(1)} s`));
    expect(rows("Slowest answer")[0]).toEqual(three((v) => `${Math.max(...ready(v)).toFixed(1)} s`));
    expect(rows("AI calls")[0]).toEqual(three((v) => String(answersOf(v).reduce((n, a) => n + modelCalls(a), 0))));
    expect(rows("List price per answer")[0]).toEqual(three((v) => `$${price(v)}`));
  });

  it("the results table of the third fix (step 5)", () => {
    const two = (cell: (version: string) => string) => ["one-call-low", "one-call-pidgin"].map(cell);
    expect(rows("Good answers refused")[0]).toEqual(two((v) => `${refused(v)} of ${withCheck(v).length}`));
    expect(rows("Late: not ready by 7.5 s")[1]).toEqual(two((v) => `${withCheck(v).filter((t) => t.readyMs > 7500).length} of ${withCheck(v).length}`));
    expect(rows("AI calls")[1]).toEqual(two((v) => String(withCheck(v).reduce((n, t) => n + t.calls.length, 0))));
    expect(docs).toContain(`Old check: ${refused("one-call-low")} of ${withCheck("one-call-low").length} good answers refused`);
    expect(docs).toContain(`Now it knows Pidgin: ${refused("one-call-pidgin")} of ${withCheck("one-call-pidgin").length}`);
  });

  it("the bars of the three findings are as long as their numbers", () => {
    const half = (version: string) => Number(percentile(ready(version), 0.5).toFixed(1));
    for (const [name, before, after] of [
      ["Late answers, of 108", late("two-calls", 7.5).length, late("one-call", 7.5).length],
      ["Half of the answers were ready within", half("one-call"), half("one-call-low")],
      ["Good answers refused, of 36", refused("one-call-low"), refused("one-call-pidgin")],
    ] as const) {
      const [was, now] = bars(name);
      expect([was.n, now.n], name).toEqual([before, after]);
      expect(was.long).toBe(1);
      expect(now.long).toBeCloseTo(after / before, 2);
    }
  });

  it("the last late one is the call the docs name: our own check refused two good screens", () => {
    const [last] = late("one-call-low", 7.5);
    expect(of("one-call-low").find((c) => c.answers.includes(last))).toMatchObject({ question: "NG05", round: 29 });
    expect(last.steps.find((s) => s.refused)?.refused).toMatch(/No ever share your PIN or code/);
    expect(modelCalls(last)).toBe(3);
    expect(docs).toContain(`the caller waited ${last.ready.toFixed(1)} seconds`);
  });

  it("thinking less: how many fewer tokens the AI wrote", () => {
    const wrote = (version: string) => answersOf(version).reduce((n, a) => n + a.steps.reduce((m, s) => m + (s.tokensOut ?? 0), 0), 0);
    expect(docs).toContain(`writes ${Math.round(100 * (1 - wrote("one-call-low") / wrote("one-call")))}% fewer tokens`);
  });

  it("what we could not fix, and what did not work (steps 3 and 4)", () => {
    const second = readRun("runs/second-20261226T085953");
    const stuck = second.turns.filter((t) => t.question === "NG04" && t.round === 14).map((t) => Math.round(t.readyMs / 1000));
    expect(stuck).toHaveLength(4);
    expect(docs).toContain(`waited ${Math.min(...stuck)} to ${Math.max(...stuck)} seconds, whichever version answered`);
    const tries = [second, readRun("runs/third-20261226T091729"), readRun("runs/third-20261226T092617")]
      .flatMap((r) => r.turns.filter((t) => t.version === "one-call-quick"))
      .flatMap((t) => t.calls.filter((c) => c.reason === "second_try"));
    expect(docs).toContain(`won only ${tries.filter((c) => !c.stopped).length} of ${tries.length} races`);
  });

  it("the fix calls the AI once unless our own check refuses, and before it every action took two calls", () => {
    expect(answersOf("one-call").every((a) => modelCalls(a) === 1)).toBe(true);
    expect(answersOf("one-call-low").filter((a) => modelCalls(a) !== 1)).toHaveLength(1);
    const acted = answersOf("two-calls").filter((a) => a.steps.some((s) => s.kind === "action"));
    expect(acted.every((a) => modelCalls(a) >= 2)).toBe(true);
    expect(docs).toContain(`It took an action in ${acted.length} of the ${answersOf("two-calls").length} answers`);
  });
});

describe("the slowest call, drawn on the docs page", () => {
  const slowest = answersOf("two-calls").reduce((a, b) => (b.ready > a.ready ? b : a));
  const drawn = [...html.docs.matchAll(/--from: ([\d.]+); --long: ([\d.]+)"><span>(.*?)<\/span><i><\/i><b>([\d.]+) s/g)].map((m) => ({
    from: Number(m[1]),
    long: Number(m[2]),
    name: words(m[3]).trim(),
    seconds: m[4],
  }));

  it("has the same spans, in the same order and at the same places as the recording", () => {
    const steps = slowest.steps.filter((s) => s.kind !== "check");
    expect(drawn.map((d) => d.name)).toEqual(["invoke_agent", ...steps.map((s) => (s.kind === "model" ? `chat ${s.reason}` : `execute_tool ${s.tool}`))]);
    expect(drawn[0]).toMatchObject({ from: 0, long: 100, seconds: slowest.ready.toFixed(1) });
    for (const [i, step] of steps.entries()) {
      const bar = drawn[i + 1];
      expect(bar.seconds, bar.name).toBe((step.to - step.from).toFixed(1));
      expect(Math.abs(bar.from - (100 * step.from) / slowest.ready), bar.name).toBeLessThan(0.3);
      expect(Math.abs(bar.long - (100 * (step.to - step.from)) / slowest.ready), bar.name).toBeLessThan(0.3);
    }
  });
});

describe("the links on the two pages", () => {
  const ids = (page: string) => [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  const links = (page: string) => [...page.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map((m) => m[1]);

  it("inside the site, all go to a page and a part that exist", () => {
    const pages: Record<string, string> = { "/": html.home, "/docs/": html.docs };
    for (const [at, page] of Object.entries(pages))
      for (const link of links(page).filter((l) => !l.startsWith("https://"))) {
        const { pathname, hash } = new URL(link, `https://call-waiting.vercel.app${at}`);
        expect(pages, `${link} on ${at}`).toHaveProperty([pathname]);
        if (hash) expect(ids(pages[pathname]), `${link} on ${at}`).toContain(hash.slice(1));
      }
  });

  it("to our own files on GitHub, all name a file that is in this repo", () => {
    const files = [...links(html.home), ...links(html.docs)].flatMap((l) => /call-waiting\/(?:blob|tree)\/main\/([^#]+)/.exec(l)?.[1] ?? []);
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) expect(existsSync(file), file).toBe(true);
  });

  it("the side menu of the docs lists every part, in order", () => {
    const menu = /<nav class="toc"[\s\S]*?<\/nav>/.exec(html.docs)![0];
    const parts = [...html.docs.matchAll(/<section id="([^"]+)">\s*<h2>(.*?)<\/h2>/g)].map((m) => [`#${m[1]}`, m[2]]);
    expect([...menu.matchAll(/<a href="([^"]+)">(.*?)<\/a>/g)].map((m) => [m[1], m[2]])).toEqual(parts);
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
