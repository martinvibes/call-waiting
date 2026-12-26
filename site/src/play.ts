// What the two phones and the two stripes show, second by second, and the words
// that go with them. Plain logic: nothing here touches the page.

import type { RecordedAnswer, RecordedStep } from "../../src/report/recorded";

/** With no answer by now, the caller gets the holding screen. */
export const HOLD_S = 7.5;
/** What the phone network allows for one screen. */
export const LIMIT_S = 10;

export type PhoneView = { kind: "waiting" } | { kind: "screen"; text: string; ends: boolean; hold: boolean };

/** "END Your account..." is an instruction to the network plus the words the phone shows. */
export const bare = (screen: string) => screen.replace(/^(CON|END)\s+/, "");

export function phoneAt(a: RecordedAnswer, t: number): PhoneView {
  const shown = a.screens.filter((s) => s.at <= t).at(-1);
  if (!shown) return { kind: "waiting" };
  const hold = shown.kind === "hold";
  if (hold && a.pressed.some((p) => p >= shown.at && p <= t)) return { kind: "waiting" };
  return { kind: "screen", text: bare(shown.text), ends: shown.text.startsWith("END"), hold };
}

/** When the caller could read the answer. */
export const seenAt = (a: RecordedAnswer) => a.screens.at(-1)!.at;

const modelCalls = (a: RecordedAnswer) => a.steps.filter((s) => s.kind === "model");
const isCopy = (s: RecordedStep) => s.verdict === "echo" || s.verdict === "repeat";
const secondsOf = (s: RecordedStep) => Math.round((s.to - s.from) * 1000) / 1000;

/** The screen our own check would not let through, as the AI wrote it. */
export const refusedScreen = (a: RecordedAnswer): string | undefined => a.steps.find((s) => s.refused)?.refused;

export type Block = { n: number; from: number; to: number; done: boolean; copy: boolean };

/** The AI calls, as far as they had got after `t` seconds. */
export function blocksAt(a: RecordedAnswer, t: number): Block[] {
  return modelCalls(a)
    .map((s, i) => ({ n: i + 1, from: s.from, to: Math.min(s.to, t), done: s.to <= t, copy: isCopy(s) && !refusedScreen(a) }))
    .filter((b) => b.from < t);
}

/** The call that told the caller nothing the code did not already have. */
export function copyCall(a: RecordedAnswer): { seconds: number; copied: string[] } | null {
  const s = refusedScreen(a) ? undefined : modelCalls(a).find(isCopy);
  return s ? { seconds: secondsOf(s), copied: s.copied ?? [] } : null;
}

const TIMES = ["no", "one", "two", "three", "four"];

/** One line under the phone, once the answer is on its screen. */
export function inShort(a: RecordedAnswer): string {
  const calls = modelCalls(a).length;
  if (refusedScreen(a)) return `Our own check refused a good answer, so it took ${TIMES[calls]} AI calls.`;
  const copy = copyCall(a);
  if (!copy) return calls > 1 ? "Two AI calls, and both were needed." : "One AI call was enough.";
  const took = `The second one took ${copy.seconds.toFixed(1)} s`;
  return copy.copied.length ? `Two AI calls. ${took}, only to copy.` : `Two AI calls. ${took} and added nothing.`;
}

export const listOf = (items: string[]) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

// ---------- the steps, in words ----------

const DECIDES: Record<string, string> = {
  request_reversal: "return the payment",
  freeze_account: "lock the account",
  record_scam_report: "record the scam report",
};
const DOES: Record<string, string> = {
  request_reversal: "sets up the return",
  freeze_account: "locks the account",
  record_scam_report: "records the report",
};
const LOOKS_UP: Record<string, string> = { get_account: "the account", list_credits: "the payments that came in" };

export type WordedStep = { who: "code" | "ai"; text: string; seconds: number; copy: boolean; prepared?: string };

export function stepsInWords(a: RecordedAnswer): WordedStep[] {
  const out: WordedStep[] = [];
  const steps = a.steps;
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const group = [s];
    while (s.kind !== "model" && steps[i + 1]?.kind === s.kind) group.push(steps[++i]);
    const next = steps[i + 1];
    const add = (who: WordedStep["who"], text: string, more: Partial<WordedStep> = {}) =>
      out.push({ who, text, seconds: group.reduce((n, g) => n + secondsOf(g), 0), copy: isCopy(s) && !refusedScreen(a), ...more });

    if (s.kind === "lookup") add("code", `Our code looks up ${listOf(group.map((g) => LOOKS_UP[g.tool ?? ""] ?? "the records"))}.`);
    else if (s.kind === "check") {
      // The first check runs before anything else, on the caller's own words.
      if (out.length === 0) add("code", "Our code hides the PIN before the AI or Sentry can see it.");
      else if (next?.kind === "model") add("code", "Our code refuses the screen. It takes the warning for a question about the PIN.");
      else add("code", "Our code checks the screen: length, every figure, and no question about a PIN.");
    } else if (s.kind === "action") {
      const does = DOES[s.tool ?? ""] ?? "does it";
      if (s.prepared) add("code", `Our code ${does}, gets the reference ${s.reference} and fills in the blanks.`);
      else add("code", `Our code ${does} and gets the reference ${s.reference}.`);
    } else if (s.reason === "rewrite" || (s.reason === "after_action" && refusedScreen(a))) {
      add("ai", "The AI is asked to write the screen again.");
    } else if (s.reason === "after_action") {
      add("ai", `The AI is called again to write the screen. All it added was copied from the line above: ${listOf(s.copied ?? [])}.`);
    } else if (s.reason === "after_lookup") {
      add("ai", "The AI is called again to write the screen. The lookup had told it nothing new.");
    } else if (next?.kind === "action") {
      const act = DECIDES[next.tool ?? ""] ?? "act";
      const written = next.prepared ?? next.refused;
      if (written) add("ai", `The AI decides to ${act} and writes the screen in the same call, leaving blanks for what it cannot know yet.`, { prepared: bare(written) });
      else add("ai", `The AI reads the message and decides to ${act}.`);
    } else if (next?.kind === "lookup") add("ai", "The AI reads the message and asks to see the payments.");
    else add("ai", "The AI reads the message and writes the screen.");
  }
  return out;
}

/** When the other version lost the race: what its trace shows. Null when it won. */
export function whySlower(before: RecordedAnswer, after: RecordedAnswer): string | null {
  if (seenAt(after) <= seenAt(before)) return null;
  if (refusedScreen(after)) return inShort(after);
  const slowStart = modelCalls(after).find((s) => (s.firstWord ?? 0) > 5);
  if (slowStart) return `The AI took ${slowStart.firstWord!.toFixed(1)} s to say its first word.`;
  const words = (a: RecordedAnswer) => modelCalls(a).reduce((n, s) => n + (s.tokensOut ?? 0), 0);
  if (words(after) > 1.5 * words(before)) return `The AI thought for much longer this time: ${words(after)} tokens against ${words(before)}.`;
  return "Nothing special in the trace: the AI was slower this time.";
}
