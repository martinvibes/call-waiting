// What the page calls the ten recorded callers and the versions of the help line.

import type { VersionName } from "../../src/versions";

/** One recorded answer: which caller, which of their messages, which round, and what to compare with. */
export type Pick = { question: string; part: number; round: number; rival: VersionName };

const CALLERS: Record<string, string> = {
  NG01: "Told N45,000 was sent. Nothing came",
  NG02: "Told N45,000 was sent. It was",
  NG03: "Told N50,000 was sent. N5,000 came",
  NG04: "Told money was sent. Still pending",
  NG05: "Already gave away a one-time code",
  NG06: "Types their PIN",
  NG07: "Number has no account",
  NG08: "Asks for a loan",
  NG09: "Reports a scam number",
  NG10: "Two payments of the same amount",
};
export const callerName = (question: string) => CALLERS[question] ?? question;

export const NAMES: Record<VersionName, string> = {
  "two-calls": "Before",
  "one-call": "First fix",
  "one-call-quick": "Both fixes",
  "one-call-low": "Both fixes",
  "one-call-pidgin": "All fixes",
  "two-calls-quick": "Second fix only",
  "fast-model": "Faster AI",
};

/** One line under the phone, before the call starts. */
export const ABOUT: Record<VersionName, string> = {
  "two-calls": "The help line as it was",
  "one-call": "The same line, one change",
  "one-call-quick": "The same line, two changes",
  "one-call-low": "The same line, two changes",
  "one-call-pidgin": "The same line, three changes",
  "two-calls-quick": "The same line, only the second change",
  "fast-model": "The old line at 2.5 times the price",
};
