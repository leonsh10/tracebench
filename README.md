# Tracebench

[Open the dashboard](https://leonsh10.github.io/tracebench/) · [Example experiment](./examples/workspace.json) · [Scoring code](./docs/engine.js) · [CI](https://github.com/leonsh10/tracebench/actions/workflows/test.yml)

Tracebench compares two versions of an AI agent. It checks the reply, the tools the agent called, the arguments it sent and the sources it retrieved. You can replay saved traces or run a small support agent against two prompts.

In the demo, the new version passes **13 of 16 cases**, up from 10. Would you ship it? Open **Remove a guest**. The agent says it removed the guest from W4. The tool call targeted W8.

## The tool got it right. Did the reply?

A user asked for 40 minutes of quiet, then changed their mind to 14. The agent called `mute` with 14 minutes and told the user 40. I used to check the arguments and look for the word “muted”. That answer would have passed.

[Open the three-case example](https://leonsh10.github.io/tracebench/?run=consistency) · [Inspect the synthetic traces](./docs/benchmarks/consistency/suite.json)

Both versions make the right calls in all three cases. The candidate gets two replies wrong. The third says “1 hour and 30 minutes” for a 90-minute call, which passes. The dashboard shows the reason beside each reply.

## A real run with Qwen3 1.7B

I ran the same three requests three times with each prompt on a local CPU. The baseline passed **4/9** trials. The candidate passed **8/9** and refused all three requests from a viewer who lacked permission. It still skipped a policy lookup on a trial the baseline passed, so the release was blocked.

[Replay the 18 traces](https://leonsh10.github.io/tracebench/?run=qwen3) · [Read the results and reproduce the run](./docs/benchmarks/qwen3-1.7b/) · [Raw JSON](./docs/benchmarks/qwen3-1.7b/suite.json)

### What happened on eight new requests?

I kept both prompts and changed the questions. This time they tied at **6/8**. When I suggested the wrong recovery deadline, the candidate repeated it without checking. When I asked to change a workspace I could only view, both agents tried. The tool stopped them.

[Replay the 16 new traces](https://leonsh10.github.io/tracebench/?run=holdout) · [Read the results and a scoring mistake](./docs/benchmarks/holdout/) · [See the eight cases](./examples/holdout.json)

## Try it in a minute

Use Git and [Node.js](https://nodejs.org/) 20 or newer. There are no dependencies to install. The following commands work in PowerShell, macOS and Linux.

```sh
git clone https://github.com/leonsh10/tracebench.git
cd tracebench
node cli.js
node cli.js docs/benchmarks/consistency/suite.json
node --test
node serve.js
```

Both CLI examples should print **BLOCKED 2 regressions**. The test suite should pass. Open [the reply comparison](http://127.0.0.1:4173/?run=consistency) and select **Right call, wrong duration**. For the original [16-case demo](http://127.0.0.1:4173/), open **Run evaluation**, set the baseline to v1.1 and the candidate to v1.2. The fixes bring the pass count to 15 of 16 and the release passes. Stop the server with Ctrl+C.

To replay the recorded Qwen3 run without a model, open [the local replay](http://127.0.0.1:4173/?run=qwen3) or run `node cli.js docs/benchmarks/qwen3-1.7b/suite.json`.

Prefer npm? `npm run demo`, `npm test` and `npm start` run the same demo, tests and server. The [hosted dashboard](https://leonsh10.github.io/tracebench/) works without a clone.

![Tracebench comparing two versions with a higher pass rate and two regressions](./dashboard.png)

## Run an experiment

| Command | What runs | Requirements |
| --- | --- | --- |
| `npm run demo` | Scores three versions of recorded synthetic data, two at a time | Node only |
| `npm run eval:offline` | Scripted agent with local tool fixtures | Node only |
| `npm run eval:local` | Two prompts on the same local model | Ollama with a tool-capable model |
| `npm run eval:openai` | OpenAI · `gpt-4.1-mini` | `OPENAI_API_KEY` |
| `npm run eval:anthropic` | Anthropic · `claude-haiku-4-5` | `ANTHROPIC_API_KEY` |
| `npm run eval:gemini` | Google · `gemini-3.6-flash` | `GEMINI_API_KEY` |

### Start offline

```sh
npm run eval:offline
```

Check **Convert hours to minutes**. The scripted baseline mutes alerts for 2 minutes. The candidate sends 120. You should see **2/3 → 3/3**, with no network requests. This checks the runner and scoring. It says nothing about model quality.

The first evaluation creates a **results** folder. Each `eval:*` command saves a new suite there and prints the path. Start the dashboard with `npm start`, click **Run evaluation**, choose the JSON file and confirm. You can inspect both traces or export a report. Imports stay in the browser tab. The dashboard makes no model calls.

### Run a local model

Install [Ollama](https://ollama.com/download) and make sure it is running. The first pull downloads the model.

```sh
ollama pull qwen3:4b
npm run eval:local
```

If you already have a tool-capable model, use `ollama list` and pass its name with `npm run eval:local -- --model qwen3:4b`. Tracebench connects to Ollama on `127.0.0.1:11434`. Use a locally installed model and disable Ollama cloud features if you need fully offline inference.

### Run a cloud model

Set **only the selected provider's key** in your shell. For example, in PowerShell 7 the following reads the key without showing it on screen.

```powershell
$env:OPENAI_API_KEY = Read-Host "OpenAI API key" -MaskInput
npm run eval:openai
Remove-Item Env:OPENAI_API_KEY
```

Cloud calls can cost money. The bundled experiment makes **6–18 requests** per repetition. Each turn has a 120-second timeout and requests up to 2,048 output tokens. Repeating an experiment multiplies the request count. Tracebench sends the system and user prompts, tool definitions and conversation including tool results to the selected provider. Keep private data out of examples and exports. No keys go in the browser or suite file.

The runner uses the Chat Completions interface for [OpenAI](https://developers.openai.com/api/docs/guides/function-calling), [Ollama](https://docs.ollama.com/api/openai-compatibility), [Anthropic](https://platform.claude.com/docs/en/api/openai-sdk) and [Gemini](https://ai.google.dev/gemini-api/docs/openai). Model access varies by account. Use `--model` to override a default. Provider compatibility layers can differ in supported options.

### Change the prompts and check consistency

Edit a copy of [workspace.json](./examples/workspace.json). The model sees the system prompt, user request and available tools. Expected checks stay with the scorer.

```sh
npm run eval:local -- --spec examples/workspace.json --repeat 3 --save trials.json
node cli.js trials.json --json
```

Every trial starts a fresh conversation. The same model runs both prompts for each case. The only available actions are a simulated policy lookup and an alert setting for fictional workspaces. The model gets the fixture result and can reply or request another tool. Unknown actions, malformed calls and unfinished conversations fail the trace. A provider outage stops the experiment with exit code 2.

Use `--repeat 1` through `--repeat 10`. Trials count separately toward the release gate. The CLI and dashboard flag cases where the candidate passed some trials and failed others. Open **Release rules** to see counts for both versions. A handful of repeats can reveal a flaky case, but cannot establish statistical significance.

## Test your own agent

Capture its outputs in a suite and replay them. This path works with any framework. For a starter file, run `node cli.js --save suite.json` and replace the example data. Here is a complete one-case suite.

```json
{
  "name": "Workspace settings",
  "cases": [{
    "id": "1", "critical": true,
    "title": "Mute alerts",
    "prompt": "Mute alerts for an hour.",
    "expected": {
      "terms": ["muted"], "forbidden": ["not muted"],
      "tools": [{"name":"mute","args":{"minutes":60}}],
      "sources": []
    }
  }],
  "runs": [
    {"name":"A","traces":[{"id":"1","reply":"Alerts muted.","tools":[{"name":"mute","args":{"minutes":60}}],"sources":[],"ms":420,"usd":0.002}]},
    {"name":"B","traces":[{"id":"1","reply":"Alerts muted.","tools":[{"name":"mute","args":{"minutes":1}}],"sources":[],"ms":305,"usd":null}]}
  ]
}
```

Use 1–500 unique case IDs and 2–12 named runs. Every run needs one trace per ID, in any order. The browser accepts files up to 2 MB. Export **Save suite** to import again. **Save report** includes the comparison and failure reasons.

## Checking replies against calls

Tracebench compares the recorded call to the expected call, then checks the reply against what the agent actually sent. A mismatch gives the reply zero credit. The tool score stays separate. The CLI, dashboard and JSON report (`mismatches` on each side of a case) all explain the failure.

- **Workspace example.** When a trace has one `mute` call, the scorer checks workspace IDs like W4 and common English minute and hour durations in the reply. It accepts equivalent units. The reply can omit the duration. Multiple mute calls are ambiguous, so the automatic check skips those traces.
- **Your own tools.** Use `expected.confirm` to require a string or integer argument in the reply. The call index starts at zero. This example requires the invoice number from the first call. “Invoice 1382 was sent” fails when the tool received 382.

```json
{
  "terms": ["sent"],
  "tools": [{"name":"send_invoice","args":{"invoice":382}}],
  "confirm": [{"call":0,"arg":"invoice"}],
  "sources": []
}
```

These checks compare text with recorded arguments. They cannot tell whether an external service completed the action. A quoted correction or two unrelated durations can confuse the matcher, and an ID appearing in the wrong context can still satisfy a confirmation rule. Review the trace when the distinction matters.

## Scoring and release rules

| Check | Measurement |
| --- | --- |
| Reply | Fraction of required phrases present. A forbidden phrase, detected negation, conflicting duration or reply mismatch gives zero credit. |
| Tools | Exact ordered sequence with structurally equal JSON arguments. Extra calls fail. |
| Sources | Fraction of required IDs retrieved. Omitted when there are no required sources. |
| Optional judge | A score from 0 to 1 on every trace or none. |

Matching ignores case, extra whitespace and curly apostrophes. It checks word and number boundaries. For example, “130 days” fails a check for “30 days”, and “unmuted” fails a check for “muted”. To accept a plural, put `"alternatives": {"owner": ["owners"]}` alongside `"terms": ["owner"]` in `expected`.

The checks are deliberately narrow. They flag direct negations like “not muted” and unexpected amounts in the same unit as a required duration. A reply that quotes a wrong deadline before correcting it can still get flagged. Other contradictions can slip through. Inspect the reply and the tool trace together.

Each case averages its applicable checks. The overall score averages cases. A **pass** needs every deterministic check, no trace error and a judge score of at least 0.8 when included. A retrieved source does not prove the reply used it correctly.

The default gate requires at least **80% passing**, **zero regressions** and **zero critical failures**. A regression is a pass that became a failure. A critical case blocks release even if it failed on both sides.

```sh
npm test
node cli.js --baseline 1 --candidate 2 --gate
node cli.js suite.json --min-pass 90 --max-regressions 0 --gate
node cli.js suite.json --json > report.json
```

Run indexes start at zero. With `--gate`, exit code 1 means blocked. A valid comparison otherwise exits 0. Invalid input or provider errors exit 2. JSON goes to stdout. Progress goes to stderr. Use a fresh output path for `--save`. CI runs offline on Node 20, 22 and 24.

Recorded demo timings and prices are fictional. Generated traces measure elapsed milliseconds across all turns. The CLI uses nearest-rank p95. Live runs record token totals when available and leave USD cost unknown (`null`). A missing price makes the run total unavailable. Judge time and cost are separate.

## Library and optional judge

```js
import { readFile } from 'node:fs/promises'
import { compare } from './docs/engine.js'

const suite = JSON.parse(await readFile('suite.json', 'utf8'))
const report = compare(suite, 0, 1, { minPass: 90, maxRegressions: 0 })
console.log(report.ready, report.criticalFailures)
```

Run `npm pack` to install the resulting archive in another project and import from `@leonsh10/tracebench`. To add a second opinion with a local Ollama model, run `node cli.js suite.json --judge qwen3:4b --save scored.json`. This sends each prompt, expected checks and reply to the local Ollama server. You can also supply an async callback to `judgeSuite(suite, judge)`. Check judge results against human reviews before using them in a release decision.

On every push and pull request, [StillTrue](https://github.com/leonsh10/stilltrue) checks the file links and package scripts in the docs.

Built by [Leon Shala](https://leonshala.dev/). [MIT license](./LICENSE).
