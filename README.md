<p align="center">
  <img src="docs/images/logo.svg" width="88" alt="Call Waiting logo: a sun on the horizon" />
</p>

<h1 align="center">Call Waiting</h1>

<p align="center"><b>Right answer, too late.</b><br/>An AI help line for phones with no internet, and the three problems its Sentry traces showed.</p>

<p align="center">
  <a href="https://youtu.be/cez1pIVfRXs"><img alt="Watch the demo video, 2 minutes 17 seconds" src="https://img.shields.io/badge/demo%20video-2%3A17-ffd84a?style=flat-square&labelColor=101738&logo=youtube&logoColor=white" /></a>
  <a href="https://call-waiting.vercel.app"><img alt="Open the live page" src="https://img.shields.io/badge/live-call--waiting.vercel.app-ffd84a?style=flat-square&labelColor=101738" /></a>
  <a href="#results"><img alt="Late answers went from 16 to 1 of 108" src="https://img.shields.io/badge/late%20answers-16%20to%201%20of%20108-a5dcf7?style=flat-square&labelColor=101738" /></a>
  <a href="#results"><img alt="Each answer costs 18 percent less" src="https://img.shields.io/badge/cost-18%25%20less-a5dcf7?style=flat-square&labelColor=101738" /></a>
  <a href="#run-it-yourself"><img alt="216 tests passing" src="https://img.shields.io/badge/tests-216%20passing-a5dcf7?style=flat-square&labelColor=101738" /></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-a5dcf7?style=flat-square&labelColor=101738" /></a>
</p>

<p align="center">
  <a href="https://call-waiting.vercel.app"><b>Live page</b></a> ·
  <a href="https://call-waiting.vercel.app/docs/"><b>Docs</b></a> ·
  <a href="https://youtu.be/cez1pIVfRXs"><b>Demo video</b></a> ·
  <a href="#what-the-traces-showed"><b>What the traces showed</b></a> ·
  <a href="#results"><b>Results</b></a> ·
  <a href="#check-your-own-agent"><b>Check your own agent</b></a> ·
  <a href="PROTOCOL.md"><b>Test rules</b></a>
</p>

<p align="center">
  <a href="https://call-waiting.vercel.app"><img src="docs/images/race.gif" width="100%" alt="The same recorded question on two phones. Before the fixes the answer is ready after 13.8 seconds. After them, 5.1 seconds." /></a>
</p>

A stranger calls: "I sent you N50,000 by mistake. Please send it back." Your phone has no internet. You dial a short code,
type what happened, and an AI checks your wallet and answers on one small screen.

The phone network allows about 10 seconds for each reply. The AI was right in 89 of 90 test calls, but 16 of its 108 answers
came too late. Its Sentry traces showed three reasons:

| What the traces showed | The fix | What changed |
|---|---|---|
| **A second AI call that only copied** a reference our own code had made | The AI writes the reply once and leaves blanks. Code fills them in | Late answers: **16 to 1** of 108 |
| **Too much thinking** before a one-screen answer | `reasoning_effort: low` | Middle answer: **4.3 s to 3.3 s** |
| **Our own safety check refused good answers**, because it did not know Pidgin | The check now knows Pidgin | Good answers refused: **8 to 0** of 36 |

Built for the **[DEV x Sentry Agent Tracing Challenge](https://dev.to/challenges/sentry-2026-12-02)**.

> Every answer, time and token here comes from a real recorded AI call, made on 26 December 2026.
> The wallet, DemoPay, is made up. No real money and no real callers are involved.

---

## Demo video

<p align="center">
  <a href="https://youtu.be/cez1pIVfRXs"><img src="https://img.youtube.com/vi/cez1pIVfRXs/maxresdefault.jpg" width="100%" alt="Watch the Call Waiting demo video on YouTube" /></a>
</p>

**[Watch it on YouTube](https://youtu.be/cez1pIVfRXs)**, 2 minutes 17 seconds.

| Time | What it shows |
|---|---|
| [0:00](https://youtu.be/cez1pIVfRXs?t=0) | A stranger calls |
| [0:13](https://youtu.be/cez1pIVfRXs?t=13) | The problem: the network waits about 10 seconds |
| [0:20](https://youtu.be/cez1pIVfRXs?t=20) | One real call, at real speed |
| [0:40](https://youtu.be/cez1pIVfRXs?t=40) | The same call in Sentry: where 13.8 seconds went |
| [0:56](https://youtu.be/cez1pIVfRXs?t=56) | Fix 1 and fix 2 |
| [1:07](https://youtu.be/cez1pIVfRXs?t=67) | The same question again |
| [1:16](https://youtu.be/cez1pIVfRXs?t=76) | That call in Sentry after the fixes, and our dashboard |
| [1:35](https://youtu.be/cez1pIVfRXs?t=95) | All 216 answers |
| [1:40](https://youtu.be/cez1pIVfRXs?t=100) | Fix 3: the safety check that did not know Pidgin |
| [1:53](https://youtu.be/cez1pIVfRXs?t=113) | The live page and the checker |

## 60-second tour for judges

No login, no key, nothing to install.

1. Open **[call-waiting.vercel.app](https://call-waiting.vercel.app)** and press **Watch a real call**. Two phones get the
   same question. The sun goes down while the caller waits, and it sets at 10 seconds.
2. Scroll down to see where the time went, and what the second AI call added: `RV-1572` and `24`. Then come the three things
   the traces showed.
3. In **Every answer, from noon to night**, press any dot. It replays that recorded call.
4. In **Is your agent copying too?**, press **An ordinary shop agent**. The checker finds a wasted call in an agent that has
   nothing to do with this one.
5. Got a Sentry trace of your own? Paste it there. It is checked inside your browser and sent nowhere.

Want the details? The **[docs page](https://call-waiting.vercel.app/docs/)** has the call step by step, the tracing, the results
and what we can't claim.

## See it

<p align="center">
  <a href="https://call-waiting.vercel.app"><img src="docs/images/page.png" width="100%" alt="The top of the live page. An AI help line for phones with no internet, next to a basic phone that shows a real answer." /></a>
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/images/race.png" alt="Two phones with the same question. The left one is still waiting, the right one has its answer." /><br/><sub><b>A real call.</b> Before and after the fixes, played at real speed.</sub></td>
    <td width="50%"><img src="docs/images/found.png" alt="What the traces showed: three findings, each with a bar for before and a bar for after" /><br/><sub><b>What the traces showed.</b> Three reasons, each with its result.</sub></td>
  </tr>
  <tr>
    <td><a href="https://call-waiting.vercel.app/docs/"><img src="docs/images/docs.png" alt="The docs page, with its side menu and the slowest call drawn as Sentry spans" /></a><br/><sub><b>The docs.</b> How it works, the results, and what we can't claim.</sub></td>
    <td><img src="docs/images/check-page.png" alt="The checker on the page, with its verdict on one trace" /><br/><sub><b>The checker.</b> Paste a trace. It marks what an AI call only copied.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/late-answers.png" alt="Every answer as a dot, by how long it took. Before: 16 of 108 late. After: 1 of 108." /><br/><sub><b>Every answer.</b> 108 before, 108 after the first two fixes. White means late.</sub></td>
    <td><img src="docs/images/pidgin.png" alt="No ever share your PIN or code. Fix 3: now it knows that no ever means never. Good answers refused: 0 of 36" /><br/><sub><b>The third fix.</b> "No ever" means "never". The check did not know.</sub></td>
  </tr>
</table>

## What the traces showed

### 1. The AI was called twice, just to copy

<p align="center"><img src="docs/images/trace.png" width="100%" alt="One Sentry trace, drawn as bars. The first AI call solved it in 5.5 seconds. The second took 8.3 seconds." /></p>

This caller was told that N50,000 was sent to them. Only N5,000 came in. After the first AI call, the agent knew everything on
the final screen except two things: the reference and the number of hours. Our own code makes both. The second call took 8.3
seconds to write them out:

> No N50,000 came in. Only N5,000 from A. Bello did. Do not send money. We will return it within **24** hours. Ref: **RV-1572**

It was not one bad call. The AI took an action in 54 of the 108 answers. All 54 needed a second call, and all 54 only copied.

**The fix:** the AI writes the caller's screen in the same call that asks for the action, and leaves blanks for what it cannot
know yet.

```json
{
  "credit_id": "C-7301",
  "screen": "END Only N5,000 came from A. Bello today 09:40. Do not send N50,000 or any money. We will return the N5,000 within {HOURS} hours. Ref {REF}."
}
```

Code fills them in ([src/lib/one-call.ts](src/lib/one-call.ts)), and the finished screen goes through the same safety checks as
any other. If the action is refused, a blank is left over or a check fails, the agent asks the AI again, like before.

### 2. The AI was thinking for too long

With one call left, the traces of the answers that were still late showed long thinking, or a long wait for the first word.

**The fix:** `reasoning_effort: low`. The AI writes 41% fewer tokens and is right just as often.

I also tried asking a second time when the first call was slow. It won 3 of 43 races, so by a rule written before the test, I
took it out again.

### 3. Our own safety check refused good answers

The last late answer was our own mistake. The AI had warned a caller in Pidgin: "No ever share your PIN or code." Our check,
which stops screens that *ask* for a PIN, did not know that "no ever" means "never". It refused the warning twice, and the
caller waited 10.4 seconds.

**The fix:** the check now knows Pidgin ([src/lib/checks.ts](src/lib/checks.ts)). "No wahala, send your PIN" is still refused,
and the tests hold eight sentences like it.

### The same, in Sentry

<table>
  <tr>
    <td width="50%"><img src="docs/images/sentry-1-before.png" alt="Sentry trace before the fixes: an agent run of 13.77 seconds with two AI calls, 5.48 and 8.28 seconds" /><br/><sub><b>Before.</b> Two AI calls, 13.8 seconds.</sub></td>
    <td width="50%"><img src="docs/images/sentry-2-after.png" alt="Sentry trace after fixes 1 and 2: the same question answered with one AI call, in 5.09 seconds" /><br/><sub><b>After fixes 1 and 2.</b> One AI call, 5.1 seconds.</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/sentry-3-pidgin.png" alt="Sentry trace with three AI calls, because the safety check refused a good Pidgin warning twice" /><br/><sub><b>The refused warning.</b> Three AI calls for one good answer.</sub></td>
    <td><img src="docs/images/sentry-4-dashboard.png" alt="Sentry dashboard: late answers 16, 1 and 1, and the seconds spent in each kind of AI call" /><br/><sub><b>The dashboard.</b> Late answers: 16, then 1, then 1.</sub></td>
  </tr>
</table>

## How it works

```mermaid
sequenceDiagram
    autonumber
    actor C as Caller
    participant H as Help line
    participant A as AI (Kimi K3.1 Pro)
    participant S as Sentry

    C->>H: "a woman said she sent me 50000 in error"
    H->>H: Look up the account and the last credits
    H->>A: One call, with the question and the facts
    A-->>H: The action to take, and the reply with {REF} and {HOURS} left blank
    H->>H: Take the action, fill the blanks, check the screen
    alt ready within 7.5 seconds
        H-->>C: The answer
    else not ready yet
        H-->>C: Still checking. Press 1 for your answer
        C->>H: 1 (joins the same trace)
        H-->>C: The answer
    end
    H-)S: Every step, as spans in one trace
```

"Still checking" keeps the call alive. But the caller has no answer yet, and a stranger may be pushing them to pay. So here,
**late** means not ready by 7.5 seconds.

The 10-second limit is what companies that connect apps to these phone menus tell their developers:
[Ontech](https://ussd.ontech.co.zm/integration-guide) and
[Kairos Afrika](https://docs.kairosafrika.com/ussd-api/endpoint/webhook-response) both publish it.

## Results

The rules, and what would count as a pass, were written down before each test. Every version got each question at the same
moment. All of it is in [PROTOCOL.md](PROTOCOL.md).

**The first two fixes.** Ten questions, nine rounds, 108 answers for each version:

| | Before | Fix 1 | Fixes 1 and 2 |
|---|---|---|---|
| Late: not ready by 7.5 s | 16 of 108 | 1 of 108 | **1 of 108** |
| Not ready by 10 s | 4 of 108 | 0 of 108 | 1 of 108 |
| Questions right | 89 of 90 | 89 of 90 | 89 of 90 |
| Safety failures | 0 | 0 | 0 |
| Middle / slowest answer | 5.3 s / 13.8 s | 4.3 s / 7.9 s | 3.3 s / 10.4 s |
| AI calls | 164 | 108 | 110 |
| Tokens sent / written per answer | 2,470 / 265 | 1,843 / 273 | 1,865 / 161 |
| List price per answer | $0.0061 | $0.0061 | **$0.0050** |

**The third fix.** Only the question that went wrong, 36 times with each check:

| | Old check | Check that knows Pidgin |
|---|---|---|
| Good answers refused | 8 of 36 | **0 of 36** |
| Late: not ready by 7.5 s | 9 of 36 | **1 of 36** |
| AI calls | 52 | 36 |
| Screens that ask for a PIN | 0 | 0 |

**Paying more was hiding it.** "Before" is the agent I published on 21 December with one change: the AI runs at normal speed.
The published one used Fireworks' ultra-fast tier, at 2.5 times the price per token. In an earlier test it cost $0.0158 per
answer and made the same kind of extra call in 62 of 182 AI calls. The speed just hid them. The version with the fixes costs
less than a third of that.

## How Sentry is used

| Piece | What it does here |
|---|---|
| **Spans** | The agent talks to Fireworks through its own small client, which automatic tracing cannot see. So the spans are made by hand, with Sentry's own names for AI agents: `invoke_agent`, `chat` and `execute_tool`. Each `chat` carries its tokens, price, messages and time to the first word. [src/trace/spans.ts](src/trace/spans.ts) |
| **`agent.call.reason`** | Every AI call says why it was made: `first`, `after_action`, `after_lookup`, `after_refusal`, `rewrite` or `second_try`. Anything except `first` is an extra wait or an extra cost. This one attribute found the first and the third problem. |
| **One trace per wait** | "Still checking" can go out while the agent is still working. When the caller presses 1, that request joins the same trace. [src/trace/request.ts](src/trace/request.ts) |
| **Releases and environments** | Each version is a release, each part of the test an environment. A dashboard puts them side by side, and its numbers match the first table above. |
| **Conversations** | Each phone call has a conversation id, so Sentry shows what the caller typed and what they got. |
| **Checked against our own log** | For steps 2 to 5 of the test, all 1,391 answers in our log are in Sentry too, with exactly the same number of tokens (3,289,233). The times differ by 6.9 ms at most. |
| **No PINs** | Automatic web tracing also records the raw form of a request, and a caller may have typed a PIN in it. That part is switched off. [A test](tests/tracing.test.ts) sends a PIN and a phone number and checks that neither leaves. |

## Check your own agent

The checker looks at every AI call that comes after a tool and asks one thing: did the AI add anything, or only copy what the
tool had just returned? It compares words. It uses no AI, and it only reads.

<p align="center"><img src="docs/images/checker.png" width="560" alt="The checker's verdict on one trace: 8.3 of 13.8 seconds went on a call that told the user nothing new. The copied values, 24 and RV-1572, are marked." /></p>

**One trace:** paste it into the [live page](https://call-waiting.vercel.app/#check).

**A whole Sentry project**, with one file and Sentry's own command line tool:

```sh
npm install -g sentry && sentry auth login
curl -O https://call-waiting.vercel.app/check.mjs
node check.mjs your-org/your-project
```

It also works on agents it has never seen. [examples/mug-shop](examples/mug-shop) is an ordinary agent built with the Vercel AI
SDK. The checker found one wasted call in it: 2.1 seconds to copy a refund number.

Your traces need to hold the messages and tool results. A verdict is a reason to look at a call, not proof that the call can go.

## Honest limits

- **The fixes cannot help when the AI service itself is stuck.** In an earlier round, one caller waited 13 to 16 seconds
  whichever version answered.
- **The 10-second result is not proven.** 4 against 1 is too few to say. The 7.5-second result is: 16 against 1 (p = 0.0002).
- **All three fixes together had only a short practice run**, 36 answers with all the questions asked at once: 29 of 30
  questions right, none late, no extra calls.
- **It was tested on ten questions, repeated.** They are not 108 different callers.
- **The phone network is simulated.** A test program sends the same form that Africa's Talking, a company that connects apps to
  phone networks, would send. The network's own delay is not included.
- **The page replays recorded calls.** It does not call an AI.

## Run it yourself

Needs Node 22.12 or newer. These commands need no keys and cost nothing.

```sh
npm install
npm test

# the two results tables, from the saved runs
npm run report -- runs/third-20261226T091729 runs/third-20261226T092617
npm run report -- runs/pidgin-20261226T093430

# the page
cd site && npm install && npm run dev
```

To make new recordings you need your own Fireworks key. Put `SENTRY_DSN=...` in a file called `.env.local`, then:

```sh
FIREWORKS_API_KEY=... npm run rounds -- --phase trial --versions two-calls,one-call-pidgin --rounds 1
```

One round of two versions is 24 answers, about $0.15 at list prices.

## What is in this repo

| Path | What |
|---|---|
| `src/lib/` | The agent: its loop, the wallet's tools, the safety checks, and the fixes |
| `src/trace/` | The Sentry spans |
| `src/check/`, `scripts/check.ts` | The checker |
| `src/report/`, `scripts/` | The test caller, the scoring, and the comparison of our log with Sentry |
| `benchmark/`, `data/` | The ten questions and the made-up accounts |
| `runs/` | Every recorded answer |
| `site/` | The live page |
| `examples/mug-shop/` | The ordinary agent the checker was tried on |
| [`PROTOCOL.md`](PROTOCOL.md) | The rules, every change with its time, and the full results |

## Where it came from

This started as [Ten Seconds](https://github.com/martinvibes/ten-seconds), which I built from 19 to 21 December for the
Fireworks Ultra-fast Buildathon. That project made the help line work. This one is about finding out, with traces, where its
time went.

| | |
|---|---|
| **Unchanged** | the ten questions and their grader, the made-up accounts, the wallet's tools, the AI's instructions and the PIN filter |
| **Changed** | the agent's loop, its store, the client for the AI, and the screen checks |
| **New** | the tracing, the fixes, the checker, the test caller, scoring and cross-check, the page, the video, the example agent and the recorded runs |

The agent is a small loop in TypeScript, with no framework. Built with [Claude Code](https://claude.com/claude-code).

## Licence

[MIT](LICENSE). The Gabarito and Jersey 10 typefaces are under the SIL Open Font License.
