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

**Plugins** (install once; motion and cloudflare stay off until a project turns them on)

Modern Web Guidance (Chrome team): web platform + Baseline guides, fetched on demand via `npx modern-web-guidance`. On everywhere.

```bash
claude plugin marketplace add GoogleChrome/modern-web-guidance && claude plugin install modern-web-guidance@googlechrome --scope user
```

Impeccable (standalone, not the plugin): critique/polish/audit; skill in `~/.claude/skills/impeccable`, 5
`impeccable-*` agents in `~/.claude/agents`. On everywhere; its design hooks are no longer global.

```bash
npx impeccable install && npx impeccable telemetry off
```

Hallmark (new pages/sites): copy `~/.claude/skills/hallmark` from the current machine (install source not recorded).

improve-animations (Emil Kowalski, MIT): the one animation skill kept.

```bash
npx skills@latest add emilkowalski/skills --skill improve-animations
```

GSAP (per project: `enable-plugins.sh motion .`):

```bash
claude plugin marketplace add greensock/gsap-skills && claude plugin install gsap-skills@gsap-skills --scope user && claude plugin disable gsap-skills@gsap-skills
```

Shopify Dev MCP:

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

claude-seo: SEO audits, schema, Core Web Vitals, GEO/AI search (29 skills, 20 agents). On everywhere (~5k always-on tokens, worth it for client sites); run `/seo setup` once and `/seo audit <url>`.

```bash
claude plugin marketplace add AgriciDaniel/claude-seo && claude plugin install claude-seo@agricidaniel-claude-seo --scope user
```

humanizer: rewrite AI-sounding prose so it reads human, via `/humanizer`.

```bash
claude plugin marketplace add blader/humanizer && claude plugin install humanizer@humanizer --scope user
```

MotionSites: cinematic scroll sites, walk-in sites and landing pages from finished designs (3 skills). On everywhere; name the skill to use it, the router still picks `hallmark`.

```bash
claude plugin marketplace add Motionsites-AI/claude-skill && claude plugin install motionsites-web-builder@motionsites --scope user
```

Matt Pocock's skills: grilling, spec/ticket flows, TDD, code review, domain modelling (27 skills). On everywhere; run `/mattpocock-skills:setup-matt-pocock-skills` once per repo before the ticket/spec skills.

```bash
claude plugin install mattpocock-skills@claude-plugins-official --scope user
```

Official WordPress skills, Shopify AI Toolkit (on everywhere) and Cloudflare (per project: `enable-plugins.sh cloudflare .`):

```bash
claude plugin marketplace add mralaminahamed/wordpress-official-agent-skills && claude plugin install wordpress-official-agent-skills@wordpress-official-agent-skills --scope user
claude plugin install shopify-ai-toolkit@claude-plugins-official --scope user
claude plugin install cloudflare@claude-plugins-official --scope user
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
