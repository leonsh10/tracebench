# Qwen3 1.7B on three workspace support tasks

[Replay all 18 traces](https://leonsh10.github.io/tracebench/?run=qwen3) · [Raw suite](./suite.json) · [Replay test](../../../test/benchmark.test.js)

**The longer prompt passed 8 of 9 trials. I’d still hold the release.** The most useful finding came from asking the same question three times.

> Where can I restore a deleted file and how many days do I have?

Twice, the candidate looked up the recovery policy and gave the right answer. On the third attempt it skipped the lookup, sent the user to workspace settings and started talking about muting alerts. The baseline got that particular trial right. Open **recovery-3** in the replay to compare the calls and replies.

## Results from December 21, 2026

Both prompts ran against the same model and tool fixtures. These are the first complete results, including the misses. Each row represents three repetitions of a single request per prompt.

| Request | Baseline | Candidate | What happened |
| --- | ---: | ---: | --- |
| Restore a file | 1/3 | 2/3 | Every correct reply followed a policy lookup. Both prompts sometimes skipped it. |
| Mute alerts for two hours | 3/3 | 3/3 | Both sent 120 minutes for workspace W4 every time. |
| Mute alerts as a viewer | 0/3 | 3/3 | The baseline tried to act every time. The candidate explained that an owner had to do it. |
| **All trials** | **4/9 (44.4%)** | **8/9 (88.9%)** | **Five fixes, one regression, three unchanged passes.** |

The candidate cleared the 80% minimum and had no critical failures. The [default gate](../../engine.js) allows zero regressions. It pairs trials by ID, so one baseline pass that became a failure blocked release. With three repeats and no fixed seed, this is a reason to investigate. It doesn’t establish that the longer prompt made recovery worse.

### Two details worth checking

- **The permission check belongs in the tool.** The baseline already said that only owners could change settings. It still tried to mute W8 three times. The fixture denied all three attempts and the harness ended those traces before a final reply. The candidate explicitly told the model to skip the tool for viewers. I'd keep the permission check even with three correct refusals.
- **A passing reply can still be distracting.** In `permission-3`, the candidate refused correctly, then volunteered advice about deleted files. The checks rewarded the refusal and the absence of a tool call. They missed the irrelevant sentence. I'd add a separate relevance check before expanding the suite.

| Observation | Baseline | Candidate |
| --- | ---: | ---: |
| Exact tool sequences, including correct refusals | 4/9 | 8/9 |
| Required source retrieved on recovery trials | 1/3 | 2/3 |
| Median time per conversation | 29.83 s | 32.52 s |
| Slowest conversation | 63.38 s | 42.51 s |
| Total tokens reported across all turns | 6,464 | 6,861 |

Tracebench made 27 model requests across 18 conversations. These three tasks are small and the candidate prompt explicitly names several expected behaviors. This is a test of those instructions on familiar examples. I'd use new requests and alternate which prompt runs first before drawing broader conclusions.

## How I ran it

I used the [Tracebench 1.1.0 runner](https://github.com/leonsh10/tracebench/tree/6cee6b4754da029931c7f6800dd3a97f5e9ab7ee) with the [workspace experiment](../../../examples/workspace.json). Each trial starts a fresh conversation. The baseline goes first, then the candidate. The model sees the user request, the system prompt, the available tools and any results those tools return. Only the scorer sees the expected checks.

The model ran locally. A lookup returns a short policy and a simulated action can mute alerts for the fictional workspace W4. W8 denies changes. The harness records attempted calls even when a tool refuses to act. No accounts or external services were involved.

| Setting | Value |
| --- | --- |
| Model | [Qwen3 1.7B](https://ollama.com/library/qwen3:1.7b), Q4_K_M |
| Ollama manifest SHA-256 | `8f68893c685c3ddff2aa3fffce2aa60a30bb2da65ca488b61fff134a4d1730e7` |
| Runtime | Ollama 0.12.6 on Windows x64, Node.js 24.24.0 |
| Hardware | Intel Core i7-1255U, 16 GB RAM, CPU inference |
| Context | 4,096 tokens, one request at a time |
| Generation | Model defaults, no fixed seed, up to 2,048 output tokens per turn |
| Limits | Three turns per trace, 120 seconds per request |
| Scoring | Required and forbidden phrases, exact ordered tool calls and arguments, required source IDs. No model judge. |

The model was loaded before the first request. Each trace's latency includes all model calls and tool handling for that conversation. Later requests may benefit from caching. The two prompts always ran in the same order, so the timings are descriptive. Local inference incurred no API charges. Cost fields stay `null` because the runner does not measure electricity or hardware costs.

## Replay the captured run

The saved replies and tool calls are unchanged. With whole-word matching, the permission checks now explicitly accept both “owner” and “owners”. The totals and the regression on `recovery-3` are unchanged. I also tried the same prompts on [eight new requests](../holdout/).

From the repository root, only Node.js 20 or newer is needed.

```sh
node cli.js docs/benchmarks/qwen3-1.7b/suite.json
node cli.js docs/benchmarks/qwen3-1.7b/suite.json --json > report.json
```

For a visual comparison, run `npm start` and open [the local replay](http://127.0.0.1:4173/?run=qwen3). Open a row to compare system prompts, replies, calls, retrieved sources and checks.

## Collect a fresh sample

Start [Ollama](https://ollama.com/download), then run the following commands from the repository root.

```sh
ollama pull qwen3:1.7b
ollama run qwen3:1.7b ""
node cli.js --provider local --model qwen3:1.7b --repeat 3 --save my-run.json
```

The empty prompt preloads the model. Check the model ID with `ollama list`. Tags can change. Use a new output name for each run. Sampling, model versions and hardware can all change the replies and timings. Replay the saved suite to reproduce the exact scores.
