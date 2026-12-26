// What each model call would cost at Fireworks' published prices.
// Sentry cannot price these model names itself (an unknown name shows as zero),
// so every chat span carries its own cost.

import type { Usage } from "../lib/fireworks";

/** Dollars per million tokens, from Fireworks' pricing page on 25 December 2026. */
export const LIST_PRICES = {
  "kimi-k3p1-pro": { input: 2.0, cached: 0.2, output: 10.0 },
  "kimi-k3p1-pro-ultrafast": { input: 5.0, cached: 0.5, output: 25.0 },
} as const;

export type Cost = { input: number; cached: number; output: number; reasoning: number; total: number };

/** "accounts/fireworks/routers/kimi-k3p1-pro-ultrafast" -> "kimi-k3p1-pro-ultrafast" */
export function shortModelName(model: string): string {
  return model.split("/").pop() ?? model;
}

/** Null when the model has no known price, so a missing price never looks like "free". */
export function costOf(model: string, usage: Usage | null): Cost | null {
  const price = LIST_PRICES[shortModelName(model) as keyof typeof LIST_PRICES];
  if (!price || !usage) return null;
  const perToken = (dollars: number) => dollars / 1_000_000;
  const cached = usage.cachedTokens * perToken(price.cached);
  const input = (usage.promptTokens - usage.cachedTokens) * perToken(price.input) + cached;
  const output = usage.completionTokens * perToken(price.output);
  const reasoning = usage.reasoningTokens * perToken(price.output);
  return { input, cached, output, reasoning, total: input + output };
}
