// The three versions of the agent that the test compares.

import type { ReplyStyle } from "./lib/engine";
import { MODELS } from "./lib/runtime";

export const VERSIONS = {
  /** The published agent, on the normal-speed model. */
  "two-calls": { model: MODELS.normalSpeed, style: "two-calls" },
  /** The fix: the model writes the screen in the same call that asks for the action. */
  "one-call": { model: MODELS.normalSpeed, style: "one-call" },
  /** No fix, but 2.5 times the price per token for a faster model. */
  "fast-model": { model: MODELS.thinker, style: "two-calls" },
} as const satisfies Record<string, { model: string; style: ReplyStyle }>;

export type VersionName = keyof typeof VERSIONS;

export function isVersionName(name: string): name is VersionName {
  return Object.hasOwn(VERSIONS, name);
}
