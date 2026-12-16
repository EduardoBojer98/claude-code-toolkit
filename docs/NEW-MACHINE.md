# New machine (CachyOS / Arch)

Full from-scratch install. The short version is in the [README](../README.md).

**Packages**

```bash
sudo pacman -S --needed git curl unzip base-devel python python-pipx jq ripgrep fd github-cli docker docker-compose gitleaks osv-scanner
```

```bash
pipx install semgrep
```

**Node 24** (fish + nvm.fish; Claude Code needs it for MCP servers and plugins)

```bash
fish -c 'fisher install jorgebucaran/nvm.fish; nvm install lts; set --universal nvm_default_version 24'
```

**Claude Code** (then run `claude` once and log in with your claude.ai account)

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

**GitHub** (for pushing your own fork)

```bash
gh auth login && gh auth setup-git
```

**This repo + install**

```bash
git clone https://github.com/EduardoBojer98/claude-code-toolkit.git ~/Documents/projects/claude-setup
```

```bash
cd ~/Documents/projects/claude-setup && bash claude-code/install.sh --dry-run
```

Read the dry run, then install and check:

```bash
bash claude-code/install.sh && claude-setup-test && claude-doctor
```

The installer links everything (edit files in the repo, never in `~/.claude`), merges the settings (your own
values win), moves anything in the way to `~/.claude/claude-setup-backups/<time>/`, and is safe to re-run.
`bash claude-code/install.sh --uninstall` undoes the newest run.

**Plugins** (install once; Taste Skill is on everywhere and loads on design requests; motion stays off until a project turns it on)

```bash
claude plugin marketplace add leonxlnx/taste-skill && claude plugin install taste-skill@taste-skill --scope user
```

Modern Web Guidance (Chrome team): web platform + Baseline guides, fetched on demand via `npx modern-web-guidance`. On everywhere.

```bash
claude plugin marketplace add GoogleChrome/modern-web-guidance && claude plugin install modern-web-guidance@googlechrome --scope user
```

UI UX Pro Max: searchable styles, palettes, font pairings and UX rules; brand, banner and slide skills. Off globally (8 skill listings); turn it on per project with `bash claude-code/enable-plugins.sh design .`

```bash
claude plugin marketplace add nextlevelbuilder/ui-ux-pro-max-skill && claude plugin install ui-ux-pro-max@ui-ux-pro-max-skill --scope user
```

Impeccable (standalone, not the plugin): skill in `~/.claude/skills/impeccable`, 5 `impeccable-*` agents in
`~/.claude/agents`. On everywhere. Its design-check hooks are in the settings template and do nothing until this is installed.

```bash
npx impeccable install && npx impeccable telemetry off
```

HyperFrames (HeyGen, HTML rendered to video): `hyperframes`, `hyperframes-cli`, `hyperframes-registry`,
`media-use`, `reverse-any-video`, `style-sampling`. Optional: the settings template turns all six off
(`skillOverrides`), because video production is not a daily workload. Install only if you make videos, then set
them to `on` in `~/.claude/settings.json`.

```bash
npx skills@latest add heygen-com/hyperframes --skill hyperframes --skill hyperframes-cli --skill hyperframes-registry --skill media-use --skill reverse-any-video --skill style-sampling
```

Animation skills (Emil Kowalski, MIT, plain SKILL.md, no scripts): `animate`, `choreograph`, `animation-performance`,
`review-animations`, `improve-animations`, `emil-design-eng`. On everywhere, loaded on motion requests.

```bash
npx skills@latest add emilkowalski/skills --skill animate --skill choreograph --skill animation-performance --skill review-animations --skill improve-animations --skill emil-design-eng
```

```bash
claude plugin marketplace add greensock/gsap-skills && claude plugin install gsap-skills@gsap-skills --scope user && claude plugin disable gsap-skills@gsap-skills
```

```bash
claude plugin marketplace add mralaminahamed/wordpress-official-agent-skills && claude plugin install wordpress-official-agent-skills@wordpress-official-agent-skills --scope user
```

```bash
claude mcp add --scope user --transport stdio shopify-dev-mcp -- npx -y @shopify/dev-mcp@1.18.0
```

Session dashboard (this repo's mod, optional, off by default; [MODS.md](MODS.md)): in a Claude Code session
`/plugin install session-dashboard@claude-setup`.

ponytail (smallest-change coding mode):

```bash
claude plugin marketplace add DietrichGebert/ponytail && claude plugin install ponytail@ponytail --scope user
```

last30days: research a topic across Reddit, HN, X, YouTube, GitHub, Polymarket (last 30 days). On everywhere, used via `/last30days <topic>`.
On first run say **no** to browser-cookie reading and the Reddit login session; add API keys only for sources you miss.

```bash
claude plugin marketplace add mvanhorn/last30days-skill && claude plugin install last30days@last30days-skill --scope user
```

claude-seo: SEO audits, schema, Core Web Vitals, GEO/AI search (29 skills, 20 agents). Off globally (the largest listing); turn it on per project with `bash claude-code/enable-plugins.sh seo .`, then `/seo setup` once and `/seo audit <url>`.

```bash
claude plugin marketplace add AgriciDaniel/claude-seo && claude plugin install claude-seo@agricidaniel-claude-seo --scope user
```

humanizer: rewrite AI-sounding prose so it reads human, via `/humanizer`.

```bash
claude plugin marketplace add blader/humanizer && claude plugin install humanizer@humanizer --scope user
```

Plannotator: browser review of plans (opens on ExitPlanMode), code diffs, files and the last reply; the
Inbox. The installer adds the `plannotator` binary to `~/.local/bin`, both plugins (`plannotator` +
`plannotator-run`, for Claude Code 2.1.326+) and 5 skills to `~/.claude/skills`. All skills are user-invoked
(`/plannotator-review`, `/plannotator-annotate`, `/plannotator-last`, ...). Restart Claude Code after.

```bash
curl -fsSL https://plannotator.ai/install.sh | bash
```

Its "extra skills" step (`plannotator-compound`, `-setup-goal`, `-visual-explainer`) can fail with
"No valid skills found"; copy them from the repo at the installed tag instead (`plannotator --version`):

```bash
v=$(plannotator --version | awk '{print $2}'); d=$(mktemp -d); git clone -q --depth 1 --branch v$v --filter=blob:none --sparse https://github.com/backnotprop/plannotator.git $d && git -C $d sparse-checkout set apps/skills/extra && cp -r $d/apps/skills/extra/plannotator-* ~/.claude/skills/ && find ~/.claude/skills/plannotator-* -name '*.test.ts' -delete
```

Astryx (Meta's React design system): the plugin's skill points agents at the `astryx` CLI. On everywhere;
run `astryx init` only inside a project that uses Astryx. The CLI's skipped postinstall only prints that hint.

```bash
claude plugin marketplace add meta/astryx && claude plugin install astryx@astryx --scope user && npm i -g @astryxdesign/cli
```

Anthropic example skills (`anthropics/skills`): mcp-builder, webapp-testing, web-artifacts-builder,
canvas-design, theme-factory, doc-coauthoring and more. `document-skills` and `claude-api` are skipped: the
desktop app already ships docx/pdf/pptx/xlsx and Claude Code has claude-api.

```bash
claude plugin marketplace add anthropics/skills && claude plugin install example-skills@anthropic-agent-skills --scope user
```

The settings template lists every marketplace above (`extraKnownMarketplaces`), so `/plugin` finds them on a new machine.
Synced from claude.ai automatically: Playwright, WordPress Dev Skills, searchfit-seo, caveman, Context7, Frontend Design.

**Docker + Lando** (WordPress sites; log out and in after the second command)

```bash
sudo systemctl enable --now docker.socket && sudo usermod -aG docker $USER
```

```bash
/bin/bash -c "$(curl -fsSL https://get.lando.dev/setup-lando.sh)"
```

**Ollama** (local models: `claude-local` main agent and `local-llm` digests)

```bash
sudo pacman -S ollama-cuda && sudo systemctl enable --now ollama
```

```bash
ollama pull gemma4:e4b && ollama pull qwen3.5:4b && ollama pull qwen2.5-coder:3b && ollama pull phi4-mini
```

**Alpaca** (native desktop chat app for Ollama). In Preferences → Instances add an **Ollama** instance at
`http://127.0.0.1:11434` with no key, so it uses this Ollama instead of installing its own.

```bash
flatpak install flathub com.jeffser.Alpaca
```

**Open WebUI** (optional browser dashboard at http://127.0.0.1:3000; create the admin account on first open)

```bash
docker run -d --name open-webui --restart always --network host -e HOST=127.0.0.1 -e PORT=3000 -e OLLAMA_BASE_URL=http://127.0.0.1:11434 -v open-webui:/app/backend/data ghcr.io/open-webui/open-webui:main
```

---
