# Mug shop

An ordinary agent built with the Vercel AI SDK. It has no tracing code of its own: Sentry's SDK records its runs by itself. It is here to show that the echo checker works on agents that know nothing about it.

```
npm install
SENTRY_DSN=... FIREWORKS_API_KEY=... npm start
```

It asks three questions. Then, from the main folder:

```
npm run check -- <your-org>/<your-project> --query 'environment:example'
```

One recorded trace of it is in [site/public/traces/shop.json](../../site/public/traces/shop.json). The checker finds one wasted call in it: 2.1 seconds, only to copy the refund number `RF-20417` and the 5 days that `refund_order` had just returned.
