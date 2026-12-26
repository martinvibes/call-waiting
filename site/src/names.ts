// What the page calls the ten recorded callers and the three versions.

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

export const NAMES: Record<VersionName, string> = { "two-calls": "Before", "one-call": "After the fix", "fast-model": "Faster AI", "one-call-quick": "After both fixes", "two-calls-quick": "Second fix only" };
