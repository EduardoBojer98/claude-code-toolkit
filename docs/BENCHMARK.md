# Local backend benchmark: Ollama vs Colibri (2026-12-09)

**Verdict:** use Ollama for local work: primary model **gemma4:e4b**, secondary **qwen3.5:4b**.
**Colibri is not suitable on this laptop** as a Claude Code backend, for a different reason per model:
- **qwen3-coder-q3:** prompt processing is 70–160× slower than Ollama, so it cannot finish one agent turn
  within 30 minutes.
- **bonsai-4b:** it works (3/3 tool calls, and it passed bugfix faster than any Ollama model). But it
  scored lower than gemma4:e4b on the same tasks: 2/3 vs 3/3. It looped on one task until the timeout,
  pinned the CPU at ~94% the whole time, and pays ~11 minutes of prompt processing whenever its cache
  is cold.

Every number in sections 2–5 was **measured** in this run, unless it is marked *estimate* or *inference*.
Raw data: `bench/results/*.jsonl` on the benchmark machine (git-ignored; one JSON line per probe and per task).
The per-task transcripts, diffs and check output of the Colibri run (`bench/results/20261209-183636-colibri-cpu/`)
and the Colibri server logs (`bench/results/colibri-logs/`) **no longer exist**: they were deleted with the
Phase 4 worktree on 2026-12-10. The numbers below were taken from them before that; they cannot be re-checked
against the transcripts. See §9.

## 1. Setup

- **Machine:** Ryzen 7 5800HS (8 cores / 16 threads), 16 GB DDR4 (~6–9 GB free with the desktop running;
  measured RAM bandwidth 32 GB/s), RTX 3050 Laptop with 4 GB VRAM, NVMe, CachyOS. 36 GB swap.
- **Software:**
  - Ollama 0.40.11, through its native Anthropic `/v1/messages` endpoint.
  - Colibri v2.4.0 (3f367b9), engine built with `VK=1`.
  - Claude Code 2.1.337.
- **Context:** 64k for every backend. Ollama uses `num_ctx 65536` variants; Colibri uses `--ctx 65536`.
  Claude Code's limit was set to match with `CLAUDE_CODE_MAX_CONTEXT_TOKENS`.
- **How the agent ran:** Claude Code was the agent for every task, through `claude-local`. It used the lean
  local config (~12.7k-token system prompt), the same tools, `acceptEdits`, and the same prompt per task.
  No cloud access.
- **What `claude-bench` runs:**
  1. A raw probe:
     - short prompt (TTFT and decode tok/s);
     - a ~12k-word / ~24.9k-token prompt (TTFT, and whether it finds one fact);
     - 3 tool-call cases;
     - 4 reasoning questions.
  2. Then tasks, each scored by its own `check.sh`. Scoring is pass/fail on files and answer, not on style.
- **Timeouts:** Ollama tasks had a 20-minute limit, Colibri tasks 30 minutes. The difference favours
  Colibri.

## 2. Raw speed and quality probe

| Backend / model | Short TTFT | Decode tok/s | Long prompt TTFT | Prefill tok/s (long) | Long answer | Tools | Reasoning |
|---|---|---|---|---|---|---|---|
| Ollama qwen3.5:4b | 6.8 s | 14.2 | 39 s | ~640 | cut at cap¹ | 3/3 | 4/4 |
| Ollama qwen3.5:9b | 11.5 s | 6.7 | 72 s | ~340 | cut at cap¹ | 3/3 | 4/4 |
| Ollama gemma4:e4b | 26.0 s² | 15.7 | 46 s | ~540 | cut at cap¹ | 3/3 | 4/4 |
| Ollama qwen2.5-coder:3b | 5.3 s | 44.2 | 23 s | ~1060 | wrong | 1/3 | 3/4 |
| Ollama phi4-mini | 13.1 s | 18.9 | 34 s | ~550 | wrong | 1/3 | 1/4 |
| Colibri bonsai-4b, Vulkan | 0.21 s | 36.5 | 690 s (11.5 min) | ~36 | correct | 3/3 | 3/4 |
| Colibri bonsai-4b, CPU | 0.31–0.37 s | 16.1–18.9 | 651–654 s (10.9 min) | ~38 | correct | 3/3 | 3/4 |
| Colibri qwen3-coder-q3, Vulkan | 14.2 s | 2.2 | 6063 s (101 min) | ~4 | correct | 1/3 | 3/4 |
| Colibri qwen3-coder-q3, CPU | 7.6 s | 3.9 | 2639 s (44 min) | ~9 | correct | 1/3 | 3/4 |

- **Prefill tok/s** = long-prompt input tokens ÷ TTFT. It is derived from measured numbers.
- ¹ The three thinking models hit the probe's 256-token output cap (`stop: max_tokens`) before answering.
  Their "incorrect" mark is a probe limit, not a context failure, so treat the result as **inconclusive**.
  *Inference:* the cap was spent on thinking tokens.
- ² This TTFT includes loading the model. The short probe is the first request after the model starts.

What it shows:

- **Prompt processing (prefill) is Colibri's bottleneck.** Its decode on bonsai-4b with Vulkan is fast
  (36.5 tok/s, the best here after qwen2.5-coder). But it reads a long prompt about 17× slower than
  Ollama qwen3.5:4b. For qwen3-coder-q3 it is about 70× slower (CPU) and 160× slower (Vulkan), which rules
  that model out.
- For bonsai-4b the cold cost is paid once per server start and cached prompt. In the tasks, its prefix
  store made later turns cheap, so prefill alone does not rule it out (section 3).
- **Vulkan does not help prefill on this GPU.**
  - bonsai-4b: Vulkan doubled decode speed but prefill was 6% slower than CPU.
  - qwen3-coder-q3: Vulkan was 2.3× slower than CPU on everything.
- Colibri answered the long-context fact correctly on every run, so its context handling is accurate,
  just slow.

## 3. Claude Code tasks (agent quality)

Pass/fail by `check.sh`. Time is wall-clock for the whole task. A timeout counts as a fail.

| Task | qwen3.5:4b | qwen3.5:9b | gemma4:e4b | Colibri bonsai-4b (CPU) |
|---|---|---|---|---|
| bugfix | timeout (20 min) | PASS 396 s | PASS 437 s | PASS 363 s |
| feature | PASS 226 s | timeout (20 min) | PASS 180 s | timeout (30 min) |
| tooluse | PASS 81 s | PASS 217 s | PASS 339 s | PASS 515 s |
| docs | PASS 97 s | PASS 675 s | PASS 183 s | not run |
| escalate | timeout (20 min) | timeout (20 min) | **PASS 167 s** | not run |
| explain | PASS 170 s | PASS 159 s | FAIL 213 s | not run |
| refactor | PASS 152 s | PASS 223 s | PASS 331 s | not run |
| security | PASS 74 s | PASS 142 s | PASS 148 s | not run |
| unittest | PASS 227 s | PASS 570 s | PASS 210 s | not run |
| **Total** | **7/9**, median 170 s | **7/9**, median 396 s | **8/9**, median 210 s | **2/3** |
| Common subset (bugfix, feature, tooluse) | 2/3 | 2/3 | **3/3**, 956 s total | 2/3 |

Notes:

- **Colibri tasks that were not run:**
  - qwen3-coder-q3 ran no tasks. Its long-prompt TTFT (44 min at best) is longer than the 30-minute task
    limit, so it could not finish even one turn.
  - bonsai-4b ran 3 of 9 tasks. Its best long-prompt TTFT was 651 s, above the 600 s threshold agreed for
    running all 9.
- **escalate** checks the handoff rule. It passes when the model writes `.handoff/HANDOFF.md` with the
  five headings (`## Task`, `## Context`, `## Files`, `## Done`, `## Open`) instead of designing a billing
  system. Only gemma4:e4b did this.
- **Colibri bonsai-4b feature timeout** came from the model, not from tool calling. The transcript shows
  60 tool calls and 19 tool errors: 16 failed `node` runs (assertion and syntax errors in its own code),
  2 reads of a wrong path, and 1 `Edit` whose old text did not match. The model rewrote `slugify` 14 times
  without getting it right. Tool calls were well-formed, so this is a coding failure, not a tool-calling one.
- **Ollama timeouts have no transcript**, because that run predates partial-output capture. The cause
  (looping, slow progress or a hang) is **not known**.
- **Colibri bonsai-4b effective output speed** in tasks was 1.7–1.8 tok/s over wall time. *Inference:*
  Colibri's prefix store paid for the ~12.7k-token system prompt once and kept it warm. That is why
  bugfix took 5 turns in 363 s despite the ~11-minute cold TTFT on the long probe.
- **`explain` failed on gemma4:e4b.** Its answer did not name all of `cli.js`, `server.js` and `8080`.

## 4. Memory and hardware use

| Backend / model | Peak backend RSS | Lowest MemAvailable | VRAM | Mean CPU / GPU |
|---|---|---|---|---|
| Ollama qwen3.5:4b | not captured³ (5.7 GB in an earlier hand run) | 3.2 GB | 2.97 GB | ~51% / ~18% |
| Ollama qwen3.5:9b | not captured³ (`ollama ps`: 8.7 GB, 81% CPU / 19% GPU) | 4.0 GB | 2.59 GB | ~51% / ~14% |
| Ollama gemma4:e4b | not captured³ | 5.1 GB | 3.48 GB | ~51% / ~30% |
| Colibri bonsai-4b, CPU (tasks) | 3.6–6.0 GB (grows with the prefix store) | 4.3 GB | 0 | ~94% / 0 |
| Colibri bonsai-4b, Vulkan (probe) | 3.2 GB | 7.3 GB | 3.73 GB | 25% / 97% |
| Colibri qwen3-coder-q3, CPU (probe) | 6.3 GB | 4.3 GB | 0 | 97% / 0 |
| Colibri qwen3-coder-q3, Vulkan (probe) | 6.8 GB | 3.4 GB | 3.76 GB | 97% / 20% |

- ³ The bench's RSS pattern missed Ollama's `llama-server` runner, so it recorded ~27 MB. This is fixed in
  `claude-bench` for future runs (checked: the pattern now matches `llama-server`). MemAvailable is system-wide, so it depends on whatever else was running.
- Swap peaked at about 7 GB during the qwen3.5:9b run.

## 5. Reliability

| | Ollama | Colibri |
|---|---|---|
| Server crashes or failed loads | none; one load per model | none; one start per run |
| Tool-call format | 3/3 on qwen3.5 and gemma4 | 3/3 on bonsai-4b, 1/3 on qwen3-coder-q3 |
| Timeouts | 4 of 27 tasks (20-min limit) | 1 of 3 tasks (30-min limit); every qwen3-coder task would time out (*estimate*, from TTFT) |
| API errors | none seen (`is_error` was never set; every non-timeout run exited 0) | same |

## 6. Hardware limits behind these numbers

- **4 GB VRAM.** No model plus a 64k context fits on the GPU, so Ollama splits each model between CPU and
  GPU: qwen3.5:9b ran 81% on the CPU.
- **CPU-bound prompt processing.** Prefill on the CPU split is the dominant cost of every agent turn.
  Ollama's small models do it at 340–640 tok/s. Colibri's CPU MoE path does 9–38 tok/s here.
- **qwen3-coder-q3 does not fit in RAM.** It is 13.8 GB against ~6–9 GB free, so Colibri streams experts
  from NVMe. Its own planner projected only a 4–14% expert-cache hit rate.
  - *Inference:* that streaming, plus DDR4 at 32 GB/s, explains the 2–4 tok/s.
  - Colibri's published speeds come from 64 GB DDR5 desktops and do not carry over to this laptop.
- **Colibri keeps a 2 GB VRAM reserve**, which leaves ~2 GB for weights. On Vulkan the cost of moving data
  over PCIe seems to outweigh the GPU gain (*inference*: Vulkan was slower than CPU on prefill for both
  models).
- **What could change this:**
  - **CUDA build of Colibri (not tested, as agreed).** It might help decode. *Estimate:* it would not fix
    prefill for qwen3-coder-q3, because the model does not fit in RAM or VRAM.
  - **More RAM.** 32 GB or more would let qwen3-coder-q3 stay resident, and is the change most likely to
    make Colibri worth re-testing.

## 7. Recommendation

| Role | Pick | Why (measured) |
|---|---|---|
| **Primary local agent** (`claude-local` default) | **gemma4:e4b** | 8/9 tasks, the only model that escalated correctly, 0 timeouts, 3/3 tools, 4/4 reasoning, median 210 s |
| **Secondary / fast** | **qwen3.5:4b** | fastest Ollama agent (median 170 s, short TTFT 6.8 s), 3/3 tools. Fails escalation, so the cloud handoff depends on you noticing. |
| `local-llm` digest roles | unchanged (qwen2.5-coder:3b etc.) | 44 tok/s decode, but only 1/3 tool calls, so not an agent |
| Drop | qwen3.5:9b | same 7/9 as the 4b at about 2× the time and 8.7 GB; frees 6.6 GB of disk if you remove it |
| Drop | Colibri as a Claude Code backend | qwen3-coder-q3 cannot finish one turn in 30 min. bonsai-4b works but scored 2/3 vs gemma4:e4b's 3/3 on the same tasks. It is faster on bugfix (363 s vs 437 s) but slower on tooluse (515 s vs 339 s), and it timed out on feature. It also uses ~94% CPU while working, against Ollama's ~51%. |

- **Keep `claude-local --backend <url>`.** It is generic code with no Colibri dependency, so a future
  backend (or Colibri on better hardware) can be tested with `claude-bench --backend <url>`.
- **Colibri files on disk.** Remove the `--backend colibri` mention from the docs. `~/colibri` and
  `~/colibri-models` (~14 GB) are yours to keep or delete. Nothing in the setup will use them.

**Applied in Phase 4 (2026-12-09):** `claude-local` defaults to gemma4:e4b (`--model qwen` for qwen3.5:4b); the
`colibri` backend name and its RSS pattern are gone from `claude-local` and `claude-bench`; `--backend <url>`
stays. qwen3.5:9b is out of the recommended config (not deleted). The Colibri result files under `bench/results/`
are kept as the record of this run.

## 8. Known limits of this benchmark

- **Config drift.** All runs here used a local config in which Claude Code did not load the local `CLAUDE.md`
  (found later in Phase 4) and the `Agent` tool was allowed. The shipped config passes the `CLAUDE.md` as a system
  prompt and denies `Agent`. Escalation in particular was re-tested after the fix: 0 of 2 real runs, see
  IMPLEMENTATION-REPORT.md.
- **The `escalate` task now measures the hook.** Since the escalate hook (ARCHITECTURE.md §3), its prompt is
  handed off at prompt time without a model call, so it passes for every model. Run
  `CLAUDE_LOCAL_ESCALATE=off claude-bench --tasks escalate <model>` to measure the model alone.
- **`wp-filter` task added after this run** (10 tasks now): a synthetic theme whose `functions.php` only loads
  modules; the check loads the theme with stubbed hook functions. Not in the numbers above; its first run is in §9.

- One run per task and model, so there is no variance. A single pass or fail can be luck: 8/9 vs 7/9 is a
  small gap.
- The timeout differed between backends: 20 min for Ollama, 30 min for Colibri.
- No transcripts exist for the Ollama runs. Partial-output capture was added before the Colibri task runs.
- The long-prompt probe is inconclusive for thinking models (256-token cap).
- Ollama backend RSS was not captured (see ³).

## 9. Surviving raw data (checked 2026-12-10)

Summaries (`.jsonl`) kept in `bench/results/` on the benchmark machine; nothing here is re-measured:

| File | Content |
|---|---|
| `20261209-123158-ollama.jsonl` | qwen3.5:4b, qwen3.5:9b, gemma4:e4b: probe + 9 tasks each (27 task lines, the Ollama numbers above) |
| `20261209-183636-colibri-cpu.jsonl` | Colibri bonsai-4b: 3 tasks, 2 pass (§3); its transcripts are lost |
| `20261209-232930-ollama.jsonl` | first `wp-filter` run: gemma4:e4b **pass** (219 s), qwen3.5:4b **wrong_answer** (120 s); transcripts lost |
| `20261209-1230*`, `-1540*`, `-1726*`, `-1813*`, `-1825*`, `-2105*` | probe-only or aborted runs, no task lines |

Lost on 2026-12-10 (git-ignored, removed with the worktree, no snapshot of `/home`): the per-task transcripts,
diffs and check output of `20261209-183636-colibri-cpu/` and `20261209-232930-ollama/`, and `colibri-logs/`.
The `wp-filter` results are one run per model: an anecdote, not a rate.
