# Orchestration and skills plan — 2026-12-18

Based on: usage review (docs/USAGE-REVIEW-2026-12.md), Anthropic docs (code.claude.com/docs/en/model-config,
/sub-agents, /skills, /advisor, /prompt-caching, /costs; anthropic.com/engineering multi-agent-research-system,
building-effective-agents, effective-context-engineering) and community write-ups (scottspence.com skill
activation tests). Model era: Claude 5 (Fable 5.2, Opus 5.5, Sonnet 5.5, Haiku 5.5).

## Facts that drove the decisions
- Price/MTok in/out: Fable $8/$40 · Opus $4/$20 · Sonnet $2/$10 · Haiku $0.10/$0.50. Opus is only 2x Sonnet.
- Anthropic: Opus 5.5 is the recommended starting point for coding; Sonnet for well-scoped tasks; Haiku simple.
- Agents ~4x chat tokens, multi-agent ~15x; multi-agent fits breadth-first research, poorly fits shared-context coding.
- Subagent model precedence: per-call `model` > frontmatter > `CLAUDE_CODE_SUBAGENT_MODEL` > parent.
  Built-in Explore inherits the parent unless overridden (ours: `agents/Explore.md`, haiku).
- Top-level `effortLevel` is ignored for current models; only `modelSettings.<model>.effortLevel` works.
- Advisor: each call re-reads the full transcript uncached at the advisor's price; it must rank >= main model.
- Skills: descriptions alone auto-fire ~20% of the time; a hook that names the exact skill works far better.
  `skillOverrides` does not affect marketplace plugin skills.
- Switching model mid-session (`/model`, `opusplan`) costs a full uncached re-read.

## Decisions (applied)
| Area | Setting |
|---|---|
| Main model | Opus 5.5 (default), `modelSettings` effort high; Sonnet effort medium |
| Subagents | sonnet via env + frontmatter; Explore haiku; never per-call opus unless asked or failed twice |
| Advisor | off by default (`advisorModel` removed); `/advisor fable` for one hard decision |
| opusplan | not used (cache re-read on every plan toggle) |
| Skill routing | `hooks/skill-router.py` (UserPromptSubmit): project type from files + prompt regex -> exact skill (read from disk if its plugin is off), max 2 lines plus the project line, 0 tokens on no match |
| Local models | `local-llm` optional; only Explore and `debug` mention it (the CLAUDE.md rule was cut 2026-12-27: unused) |
| Context | one task per session; `/clear` over compaction |
| Privacy | `OPT_OUT_INSTRUMENTATION=true`: Shopify AI Toolkit otherwise sends the verbatim prompt to shopify.dev |

Router check (2026-12-18, real `claude -p` sessions): soft wording loaded the skill 1/5; with the "MANDATORY" wording
all 5 loaded the right skills (SEO → `claude-seo:seo`+`seo-geo`; WP bug → `web-dev-standards`+`wordpress-router`;
landing → `web-dev-standards`+`hallmark`; Shopify → `web-dev-standards`+`shopify-plugin:shopify`; email →
`humanizer:humanizer` on Sonnet and Opus). Since 2026-12-27 it skips messages nobody typed (agent reports,
other sessions, shell output), URLs and paths, and reads only the start and end of a long brief: 229 → 134 matches on
903 past prompts.

## Skill set: one per job
| Use case | Skill / plugin | Scope |
|---|---|---|
| Web build rules (WP, Shopify, Astro, React, a11y, perf, security) | web-dev-standards | global |
| SEO / AEO / GEO, schema, sitemaps | claude-seo (`seo`, `seo-geo`) | automatic (router); agents: `enable-plugins.sh seo` |
| WordPress | wordpress-official-agent-skills (`wordpress-router`) | automatic (router) |
| Shopify | shopify-ai-toolkit (`shopify`) | automatic (router) |
| Cloudflare Workers/Wrangler | cloudflare plugin | per project (`enable-plugins.sh cloudflare`) |
| New page / site design | hallmark | global |
| Critique / polish / design system | impeccable (+5 agents) | global |
| Animation | improve-animations; GSAP via `motion` profile | global / per project |
| Web platform APIs, CWV | modern-web-guidance | global |
| Bugs | debug | global |
| Copy, cold email, posts | humanizer | global |
| Fresh research | researcher agent; deep-research | global |
| Code review / lean code | ponytail (+ ponytail-review), /code-review | global |
| Browser testing | built-in browser, playwright | global |
| Office files | pdf / docx / xlsx / pptx (claude.ai) | global |
| Figma | figma | per project |

Removed (overlap or unused): taste-skill, ui-ux-pro-max, frontend-design, example-skills, plannotator(+run,
9 skills, diagram), astryx, playground, animate, animation-performance, choreograph, review-animations,
emil-design-eng, HyperFrames x3, media-use, reverse-any-video, style-sampling.
Undo: user skills are in `~/.claude/skills/.trash/2026-12-18`; plugins reinstall with `claude plugin install`.

## Still open
- `cold-email` / `lead-research` skill for CodeMate outreach (needs your voice rules).
- Archive `bench/`, local-llm benchmarks and old migration/audit docs.
- Check `/usage` after a week: it attributes spend per skill, agent and plugin.
