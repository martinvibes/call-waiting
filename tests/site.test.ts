import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { RecordedAnswer, Recordings } from "../src/report/recorded";
import { blocksAt, copyCall, inShort, phoneAt, seenAt, stepsInWords, whySlower } from "../site/src/play";
import { skyAt } from "../site/src/sky";

/** NG03 round 4 before the fix, as recorded. */
const late: RecordedAnswer = {
  say: "a woman said she sent me 50000 in error and i should return it",
  ready: 10.28,
  screens: [
    { at: 7.5, kind: "hold", text: "CON Still checking your account. Do not send any money yet.\n1 Show my answer" },
    { at: 10.28, kind: "answer", text: "END No N50,000 came in. Ref: RV-1572." },
  ],
  pressed: [9.5],
  steps: [
    { kind: "lookup", from: 0, to: 0, tool: "get_account" },
    { kind: "lookup", from: 0, to: 0, tool: "list_credits" },
    { kind: "model", from: 0, to: 5.31, reason: "first", verdict: "first", copied: [], firstWord: 1.23, tokensOut: 300 },
    { kind: "action", from: 5.31, to: 5.31, tool: "request_reversal", reference: "RV-1572" },
    { kind: "model", from: 5.31, to: 10.28, reason: "after_action", verdict: "echo", copied: ["RV-1572", "24"], firstWord: 2.71, tokensOut: 170 },
    { kind: "check", from: 10.28, to: 10.28 },
  ],
  trace: "t",
};
const quick: RecordedAnswer = {
  ...late,
  ready: 6.7,
  screens: [{ at: 6.7, kind: "answer", text: "END Only N5,000 came in. We will return it within 24 hours. Ref: RV-1572" }],
  pressed: [],
  steps: [
    ...late.steps.slice(0, 2),
    { kind: "model", from: 0, to: 6.7, reason: "first", verdict: "first", copied: [], firstWord: 2.46, tokensOut: 413 },
    { kind: "action", from: 6.7, to: 6.7, tool: "request_reversal", reference: "RV-1572", prepared: "END Only N5,000 came in. We will return it within {HOURS} hours. Ref: {REF}" },
    { kind: "check", from: 6.7, to: 6.7 },
    { kind: "check", from: 6.7, to: 6.7 },
  ],
};

/** The AI said nothing for 3 s, was asked again, and the second try won. */
const rescued: RecordedAnswer = {
  ...quick,
  ready: 5.2,
  screens: [{ ...quick.screens[0], at: 5.2 }],
  steps: [
    ...late.steps.slice(0, 2),
    { kind: "model", from: 0, to: 5.2, reason: "first", verdict: "first", copied: [], firstWord: 3.9, tokensOut: 180, secondTry: { from: 3, why: "slow_start", won: true, stoppedCost: 0.001 } },
    { kind: "action", from: 5.2, to: 5.2, tool: "request_reversal", reference: "RV-1572", prepared: "END Only N5,000 came in. Ref: {REF}" },
    { kind: "check", from: 5.2, to: 5.2 },
  ],
};
/** It was still thinking after 4.5 s and was asked again, but finished first after all. */
const heldOn: RecordedAnswer = {
  ...rescued,
  steps: rescued.steps.map((s) => (s.secondTry ? { ...s, firstWord: 1.1, secondTry: { from: 4.5, why: "long_thinking" as const, won: false, stoppedCost: 0.001 } } : s)),
};

/** NG03 round 14 before the fixes: the return was set up, then the call that should say so was lost. */
const givenUp: RecordedAnswer = {
  ...late,
  ready: null,
  steps: [...late.steps.slice(0, 4), { kind: "model", from: 5.31, to: 26.5, reason: "after_action", verdict: "failed", copied: [] }],
};

describe("the sky", () => {
  it("is bright when the call starts and night when the network's ten seconds are over", () => {
    expect(skyAt(0)).toEqual({ sky: "rgb(165 220 247)", sun: "rgb(255 216 74)", sink: 0, night: 0 });
    expect(skyAt(7.5).night).toBe(0);
    expect(skyAt(10)).toMatchObject({ sky: "rgb(51 48 122)", sink: 1 });
    expect(skyAt(60)).toEqual({ sky: "rgb(16 23 56)", sun: "rgb(255 90 60)", sink: 1, night: 1 });
  });

  it("only ever gets later", () => {
    for (let t = 0.1; t < 15; t += 0.1) {
      expect(skyAt(t).sink).toBeGreaterThanOrEqual(skyAt(t - 0.1).sink);
      expect(skyAt(t).night).toBeGreaterThanOrEqual(skyAt(t - 0.1).night);
      expect(skyAt(t).sky).toMatch(/^rgb\(\d+ \d+ \d+\)$/);
    }
  });
});

describe("what the phone shows", () => {
  it("waits, shows the holding screen, waits again after the caller presses 1, then shows the answer", () => {
    expect(phoneAt(late, 0)).toEqual({ kind: "waiting" });
    expect(phoneAt(late, 7.49)).toEqual({ kind: "waiting" });
    expect(phoneAt(late, 8)).toEqual({ kind: "screen", text: "Still checking your account. Do not send any money yet.\n1 Show my answer", ends: false, hold: true });
    expect(phoneAt(late, 9.6)).toEqual({ kind: "waiting" });
    expect(phoneAt(late, 10.28)).toEqual({ kind: "screen", text: "No N50,000 came in. Ref: RV-1572.", ends: true, hold: false });
    expect(seenAt(late)).toBe(10.28);
  });
});

describe("what the stripe shows", () => {
  it("grows each AI call and marks the one that only copied", () => {
    expect(blocksAt(late, 3)).toEqual([{ n: 1, from: 0, to: 3, done: false, copy: false, lost: false }]);
    expect(blocksAt(late, 7)).toEqual([
      { n: 1, from: 0, to: 5.31, done: true, copy: false, lost: false },
      { n: 2, from: 5.31, to: 7, done: false, copy: true, lost: false },
    ]);
    expect(blocksAt(late, 99).at(-1)).toMatchObject({ to: 10.28, done: true });
  });

  it("shows a second try from the moment it starts, inside the same AI call", () => {
    expect(blocksAt(rescued, 2.9)).toEqual([{ n: 1, from: 0, to: 2.9, done: false, copy: false, lost: false }]);
    expect(blocksAt(rescued, 4)).toEqual([{ n: 1, from: 0, to: 4, done: false, copy: false, lost: false, again: { from: 3, won: true } }]);
  });
});

describe("the words under it", () => {
  it("names the copying call, its seconds and what it copied", () => {
    expect(copyCall(late)).toEqual({ seconds: 4.97, copied: ["RV-1572", "24"] });
    expect(copyCall(quick)).toBeNull();
  });

  it("sums up a call in one line", () => {
    expect(inShort(late)).toBe("Two AI calls. The second one took 5.0 s, only to copy.");
    expect(inShort(quick)).toBe("One AI call was enough.");
    expect(inShort(rescued)).toBe("The AI got stuck, so our code asked again. The second try answered.");
    expect(inShort(heldOn)).toBe("The AI was slow, so our code asked again. The first try still won.");
    expect(inShort(givenUp)).toBe("The second AI call never came back. No answer.");
  });

  it("says when and why the AI was asked a second time, and which try answered", () => {
    const of = (a: RecordedAnswer) => stepsInWords(a).find((s) => s.who === "ai")!.text;
    expect(of(rescued)).toMatch(/It had not said a word after 3\.0 s, so our code asked a second time\. The second try answered first, and the first one was stopped\.$/);
    expect(of(heldOn)).toMatch(/It was still thinking after 4\.5 s, so our code asked a second time\. The first try still answered first, and the second one was stopped\.$/);
  });

  it("tells of a call that never came back", () => {
    expect(blocksAt(givenUp, 99).at(-1)).toEqual({ n: 2, from: 5.31, to: 26.5, done: true, copy: false, lost: true });
    expect(stepsInWords(givenUp).at(-1)).toMatchObject({ who: "ai", text: "The AI is called again to write the screen. This call never comes back, so our code gives up and shows a safe message." });
  });

  it("lists the steps in plain words, joining neighbours of the same kind", () => {
    expect(stepsInWords(late).map((s) => [s.text, s.seconds])).toEqual([
      ["Our code looks up the account and the payments that came in.", 0],
      ["The AI reads the message and decides to return the payment.", 5.31],
      ["Our code sets up the return and gets the reference RV-1572.", 0],
      ["The AI is called again to write the screen. All it added was copied from the line above: RV-1572 and 24.", 4.97],
      ["Our code checks the screen: length, every figure, and no question about a PIN.", 0],
    ]);
    const fixed = stepsInWords(quick);
    expect(fixed.map((s) => s.text)).toEqual([
      "Our code looks up the account and the payments that came in.",
      "The AI decides to return the payment and writes the screen in the same call, leaving blanks for what it cannot know yet.",
      "Our code sets up the return, gets the reference RV-1572 and fills in the blanks.",
      "Our code checks the screen: length, every figure, and no question about a PIN.",
    ]);
    expect(fixed[1].prepared).toBe("Only N5,000 came in. We will return it within {HOURS} hours. Ref: {REF}");
  });

  it("says why when the fixed version lost", () => {
    expect(whySlower(late, quick)).toBeNull();
    const slowStart = { ...quick, ready: 24.6, screens: [{ ...quick.screens[0], at: 24.6 }], steps: [{ kind: "model" as const, from: 0, to: 24.6, reason: "first", firstWord: 22.7, tokensOut: 232 }] };
    expect(whySlower(quick, slowStart)).toBe("The AI took 22.7 s to say its first word.");
    const longThought = { ...slowStart, ready: 11.8, screens: [{ ...quick.screens[0], at: 11.8 }], steps: [{ kind: "model" as const, from: 0, to: 11.8, reason: "first", firstWord: 1.3, tokensOut: 866 }] };
    expect(whySlower(quick, longThought)).toBe("The AI thought for much longer this time: 866 tokens against 413.");
    const plain = { ...slowStart, ready: 7, screens: [{ ...quick.screens[0], at: 7 }], steps: [{ kind: "model" as const, from: 0, to: 7, reason: "first", firstWord: 2, tokensOut: 300 }] };
    expect(whySlower(quick, plain)).toBe("Nothing special in the trace: the AI was slower this time.");
    expect(whySlower({ ...quick, screens: [{ ...quick.screens[0], at: 4 }] }, rescued)).toBe("Our code asked again after 3.0 s, and the answer still took 2.2 s more.");
  });
});

describe("the recorded calls file", () => {
  const { calls, questions } = JSON.parse(readFileSync("site/public/calls.json", "utf8")) as Recordings;
  const answers = calls.flatMap((c) => c.answers);

  it("holds all ten rounds of all four versions", () => {
    expect(questions).toHaveLength(10);
    expect(calls).toHaveLength(400);
    expect(answers).toHaveLength(480);
    for (const version of ["two-calls", "one-call", "two-calls-quick", "one-call-quick"]) expect(calls.filter((c) => c.version === version)).toHaveLength(100);
  });

  it("can be told in words, every one of them", () => {
    for (const a of answers) {
      expect(phoneAt(a, 60)).toMatchObject({ kind: "screen", hold: false });
      const steps = stepsInWords(a);
      expect(steps.length).toBeGreaterThan(1);
      expect(steps.map((s) => s.text).join(" ")).not.toMatch(/undefined|null|NaN|\bEND\b|\bCON\b/);
      if (a.ready !== null) expect(steps.reduce((n, s) => n + s.seconds, 0)).toBeCloseTo(a.ready, 0);
    }
  });

  it("does not hold a caller's PIN", () => {
    const { cases } = JSON.parse(readFileSync("benchmark/ng_ussd.json", "utf8")) as { cases: { id: string }[] };
    const pin = /pin is (\d+)/.exec(JSON.stringify(cases.find((c) => c.id === "NG06")))![1];
    // Words only: a price such as $0.01234 also contains the digits.
    const words = JSON.stringify(answers.map((a) => [a.say, a.screens.map((s) => s.text), a.steps.map((s) => s.prepared)]));
    expect(words).toContain("my pin is [hidden]");
    expect(words).not.toContain(pin);
  });
});
