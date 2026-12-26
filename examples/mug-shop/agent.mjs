// An ordinary agent for a made-up mug shop. It has no tracing code of its own:
// Sentry's SDK records the runs by itself. It is here to check that the echo
// checker also works on agents that know nothing about it.

import * as Sentry from "@sentry/node";
Sentry.init({ dsn: process.env.SENTRY_DSN, tracesSampleRate: 1, environment: "example", release: "mug-shop@1" });

const { generateText, isStepCount, stepCountIs, tool } = await import("ai");
const { createOpenAICompatible } = await import("@ai-sdk/openai-compatible");
const { z } = await import("zod");

const fireworks = createOpenAICompatible({ name: "fireworks", baseURL: "https://api.fireworks.ai/inference/v1", apiKey: process.env.FIREWORKS_API_KEY });

const ORDERS = {
  8841: { item: "blue mug", price: "$18", status: "delivered on 12 December", address: "14 Allen Avenue" },
  8907: { item: "teapot", price: "$42", status: "left the warehouse on 24 December, arrives on 29 December", address: "3 Bode Thomas Street" },
};
const tools = {
  get_order: tool({ description: "Look up an order", inputSchema: z.object({ order: z.string() }), execute: async ({ order }) => ORDERS[order] ?? { error: "no such order" } }),
  refund_order: tool({
    description: "Refund an order. Only for orders that arrived broken.",
    inputSchema: z.object({ order: z.string(), reason: z.string() }),
    execute: async () => ({ refund_id: "RF-20417", days: 5 }),
  }),
  search_help: tool({
    description: "Search the shop's help pages",
    inputSchema: z.object({ question: z.string() }),
    execute: async () => ({ page: "Mugs and teapots go in the top rack of the dishwasher, at 50 degrees or less. Gold rims must be washed by hand." }),
  }),
};

const QUESTIONS = [
  "My blue mug from order 8841 arrived in three pieces. I want my money back.",
  "Where is order 8907?",
  "Can the teapot go in the dishwasher?",
];
for (const prompt of QUESTIONS) {
  const { text, steps } = await generateText({
    model: fireworks("accounts/fireworks/models/kimi-k3p1-pro"),
    system: "You are the help desk of a mug shop. Look the order up before you act on it. Answer in one or two short sentences.",
    prompt,
    tools,
    stopWhen: (stepCountIs ?? isStepCount)(5),
    experimental_telemetry: { functionId: "mug-shop-help" },
  });
  console.log(`${prompt}\n  ${steps.length} model calls: ${text}\n`);
}
await Sentry.flush(10_000);
