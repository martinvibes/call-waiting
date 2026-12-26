// The shape of the recorded calls that the web page plays back.
// scripts/export.ts writes it, the page reads it. All times are in seconds from
// the moment the caller's words arrived.

import type { Verdict } from "../check/echo";
import type { Stuck } from "../lib/second-try";
import type { VersionName } from "../versions";

export type RecordedStep = {
  kind: "lookup" | "model" | "action" | "check";
  from: number;
  to: number;
  /** The tool's name, for lookups and actions. */
  tool?: string;
  /** What an action gave back: the reference, and the hours if there are any. */
  reference?: string;
  /** Model calls only. */
  reason?: string;
  verdict?: Verdict;
  copied?: string[];
  firstWord?: number;
  tokensIn?: number;
  tokensOut?: number;
  cost?: number;
  /** The call got stuck, so it was asked again. The try that did not win was stopped, and its price is an estimate. */
  secondTry?: { from: number; why: Stuck; won: boolean; stoppedCost: number };
  /** The caller's screen as the model wrote it, blanks still in it. */
  prepared?: string;
};

export type RecordedAnswer = {
  /** What the caller typed. Secrets are already hidden. */
  say: string;
  /** When the checked answer was ready. Null if the agent gave up. */
  ready: number | null;
  /** What was on the phone, and from when. A held answer has the holding screen first. */
  screens: { at: number; kind: "answer" | "hold" | "fallback"; text: string }[];
  /** When the caller pressed 1 after a holding screen. */
  pressed: number[];
  steps: RecordedStep[];
  trace: string;
};

export type RecordedCall = { version: VersionName; question: string; round: number; correct: boolean; answers: RecordedAnswer[] };

export type Recordings = {
  recordedOn: string;
  questions: { id: string; title: string }[];
  calls: RecordedCall[];
};
