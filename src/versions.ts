// The versions of the agent that the test compares.

import type { ReplyStyle } from "./lib/engine";
import { MODELS } from "./lib/runtime";
import { WATCH, type Wait } from "./lib/second-try";

type Setup = { model: string; style: ReplyStyle; effort?: "low"; secondTry?: Wait; pidginCheck?: true };

export const VERSIONS = {
  /** The published agent, on the normal-speed model. */
  "two-calls": { model: MODELS.normalSpeed, style: "two-calls" },
  /** The fix: the model writes the screen in the same call that asks for the action. */
  "one-call": { model: MODELS.normalSpeed, style: "one-call" },
  /** No fix, but 2.5 times the price per token for a faster model. */
  "fast-model": { model: MODELS.thinker, style: "two-calls" },
  /** Both fixes: one call, less thinking, and a second try when that call is stuck. */
  "one-call-quick": { model: MODELS.normalSpeed, style: "one-call", effort: "low", secondTry: WATCH },
  /** The same without the second try, to see whether the second try earns its place. */
  "one-call-low": { model: MODELS.normalSpeed, style: "one-call", effort: "low" },
  /** All three fixes: one call, less thinking, and a check on the screens that knows Pidgin. */
  "one-call-pidgin": { model: MODELS.normalSpeed, style: "one-call", effort: "low", pidginCheck: true },
  /** Only the second fix, to see what each of them does. */
  "two-calls-quick": { model: MODELS.normalSpeed, style: "two-calls", effort: "low", secondTry: WATCH },
} as const satisfies Record<string, Setup>;

export type VersionName = keyof typeof VERSIONS;

export function isVersionName(name: string): name is VersionName {
  return Object.hasOwn(VERSIONS, name);
}
