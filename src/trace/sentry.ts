// Starts Sentry for one server. Each version of the agent runs as its own
// release, so Sentry can compare "before" and "after" by release.

import * as Sentry from "@sentry/node";

export function startSentry(opts: {
  dsn?: string;
  release: string;
  environment: string;
  /** Test hook: catch what would be sent instead of sending it. */
  transport?: Sentry.NodeOptions["transport"];
}): void {
  if (!opts.dsn) return;
  Sentry.init({
    dsn: opts.dsn,
    release: opts.release,
    environment: opts.environment,
    transport: opts.transport,
    tracesSampleRate: 1,
    // Never send our trace ids to the model provider.
    tracePropagationTargets: [],
    // We make our own span for each phone request. The automatic one would also
    // copy the raw form into Sentry, and a caller may have typed a PIN in it.
    integrations: (defaults) => defaults.filter((i) => i.name !== "Http" && i.name !== "NodeFetch"),
  });
}
