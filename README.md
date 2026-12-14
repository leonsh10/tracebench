# Tracebench

[Interactive demo](https://leonsh10.github.io/tracebench/) · [Test workflow](./.github/workflows/test.yml) · [Scoring engine](./docs/engine.js)

The agent said it removed the right guest. It even returned the right workspace ID. Then I checked the tool call.

Tracebench compares two sets of recorded AI agent traces against the same expectations. In the synthetic demo, version 1.1 passes three more cases than version 1.0, but breaks two tasks that previously worked. Open **Remove a guest** to see the wrong workspace ID. Then compare 1.1 with 1.2 to see which checks still fail.

![Tracebench comparing agent runs with a higher pass rate and two regressions](./dashboard.png)

## Try it

Use Node.js 20 or later. The engine, CLI and dashboard have no third-party runtime dependencies.

```sh
node --test
node cli.js
node cli.js --baseline 1 --candidate 2 --gate
node serve.js
```

Open [the dashboard](http://127.0.0.1:4173). Choose **Run evaluation** to select any two runs, adjust the release rules or load a suite. Use the score chart or a table row to open the full comparison. History remembers the last 12 comparisons in this tab until reload.

## Bring your own runs

```sh
node cli.js --save suite.json
node cli.js suite.json --json > report.json
node cli.js suite.json --min-pass 90 --max-regressions 0 --gate
```

Replace the example output with captured traces from your system. A suite is a JSON object with a name, test cases and two to twelve named runs. Use the same unique case IDs in each run. The order of traces can differ. For example, here is a complete one-case suite.

```json
{
  "name": "Workspace settings",
  "cases": [{
    "id": "1",
    "title": "Mute alerts",
    "prompt": "Mute alerts for an hour.",
    "expected": {
      "terms": ["muted"],
      "tools": [{"name":"mute","args":{"minutes":60}}],
      "sources": ["alerts"]
    }
  }],
  "runs": [
    {"name":"A","traces":[{"id":"1","reply":"Alerts muted.","tools":[{"name":"mute","args":{"minutes":60}}],"sources":["alerts"],"ms":420,"usd":0.002}]},
    {"name":"B","traces":[{"id":"1","reply":"Alerts muted.","tools":[{"name":"mute","args":{"minutes":1}}],"sources":["alerts"],"ms":305,"usd":0.001}]}
  ]
}
```

Measure latency in milliseconds and total request cost in USD. Include empty arrays for absent sources or tools. The dashboard accepts up to 500 cases and 2 MB per file. Export a suite to reimport it. Reports contain the checks and both traces for each case. Keep exports private when they include sensitive data.

## Use the library

Run `npm pack` in this repository, then install the resulting file from another project with `npm install /path/to/leonsh10-tracebench-1.0.0.tgz`. The package is also installable directly from a checkout. It exports ES modules.

```js
import { readFile } from 'node:fs/promises'
import { compare } from '@leonsh10/tracebench'

const suite = JSON.parse(await readFile('suite.json', 'utf8'))
const report = compare(suite, 0, 1, { minPass: 90, maxRegressions: 0 })
console.log(report.ready, report.cases.filter(c => !c.b.pass))
```

## Scoring

| Check | Measurement |
| --- | --- |
| Reply | Fraction of required phrases found as case-insensitive substrings |
| Tools | Exact ordered call list with structurally equal JSON arguments. Extra calls fail. |
| Retrieval | Fraction of required source IDs retrieved. Skipped when no sources are required. |
| Optional judge | Score between 0 and 1, supplied on every trace or none |

The case score is the equally weighted mean of applicable checks. Run score averages case scores. A pass requires every deterministic check plus a judge score of at least 0.8 if present. A regression is a pass that became a failure. A fix is the reverse. A case that fails twice stays failed regardless of its score change. Pass rate and score deltas use percentage points. The CLI reports nearest-rank p95 latency.

The default gate requires at least 80% passing cases and zero regressions. With `--gate`, exit code 1 blocks a release. Invalid data and judge errors exit 2. Without the flag the CLI returns 0 for a valid comparison, including a blocked one. For a real release, replace the sample command in the workflow with your own sanitized suite.

## Optional model judge

If you already run Ollama with a local model, replace MODEL with its local name.

```sh
node cli.js suite.json --judge MODEL --save scored.json
```

The adapter sends each prompt, expected checks and reply to the Ollama server at `127.0.0.1:11434`. Use a locally installed model and check its terms. The server needs to support JSON responses. You can also implement your own asynchronous scoring callback with `judgeSuite(suite, judge)`. This is the only optional model step. The dashboard evaluates JSON in memory, makes no model calls and never sends traces to a server.

## Limits

All bundled replies, tool calls, costs and timings are fictional. The demo replays traces and checks them without executing tools. Phrase matching misses paraphrases and can reward a negated claim. Source recall does not measure factual grounding. Calibrate judges against human reviews and repeat real runs before relying on a threshold. Judge runtime and cost are separate from the supplied measurements.

Built by [Leon Shala](https://leonshala.dev/). Released under the [MIT license](./LICENSE).
