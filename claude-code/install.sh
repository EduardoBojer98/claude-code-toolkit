#!/usr/bin/env bash
# Install the Claude Code user layer from this repo: ~/.claude (cloud mode), ~/.claude-local (lean local mode)
# and the commands in ~/.local/bin. Safe to re-run: links are refreshed, anything in the way is moved to
# ~/.claude/claude-setup-backups/<timestamp>/ (never deleted), settings are merged (your values win, lists
# are unioned) plus the explicit migrations below, and each run that changes something writes a manifest there.
#
#   bash claude-code/install.sh                  # install / update
#   bash claude-code/install.sh --dry-run        # show what would change, change nothing
#   bash claude-code/install.sh --no-settings    # links only, leave settings.json alone
#   bash claude-code/install.sh --uninstall      # undo the newest install run (add --dry-run to preview)
# CLAUDE_SETUP_LINK_ROOT=<checkout> with --dry-run previews an install from that checkout while running this one
# (e.g. a branch worktree whose content is about to be merged there).
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/.." && pwd)"
SRC="${CLAUDE_SETUP_LINK_ROOT:-$REPO}"   # where links point; differs from REPO only for a preview
DEST="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
LOCAL="${CLAUDE_LOCAL_CONFIG_DIR:-$HOME/.claude-local}"
BIN="$HOME/.local/bin"
TS="$(date +%Y%m%d-%H%M%S)"
# Backups live outside skills/ and agents/: Claude Code would load a skill or agent copy left there.
BAKROOT="$DEST/claude-setup-backups"
BAK="$BAKROOT/$TS"; n=1
while [[ -e "$BAK" ]]; do BAK="$BAKROOT/$TS-$n"; n=$((n + 1)); done  # one dir per run, even within a second
bak() { echo "$BAK/${1#"$HOME"/}"; }
DRY=0; SETTINGS=1; UNINSTALL=0
for a in "$@"; do
  case "$a" in
    --dry-run) DRY=1 ;;
    --no-settings) SETTINGS=0 ;;
    --uninstall) UNINSTALL=1 ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) echo "Unknown option: $a" >&2; exit 1 ;;
  esac
done

[[ "$SRC" == "$REPO" || $DRY -eq 1 ]] || { echo "CLAUDE_SETUP_LINK_ROOT is for --dry-run previews only." >&2; exit 1; }

for dep in python3 jq; do
  command -v "$dep" >/dev/null || { echo "Missing $dep (CachyOS: sudo pacman -S $dep)." >&2; exit 1; }
done

run() { if [[ $DRY -eq 1 ]]; then echo "would: $*"; else "$@"; fi; }
note() { [[ $DRY -eq 1 ]] || { mkdir -p "$BAK"; printf '%s\n' "$*" >> "$BAK/manifest.txt"; }; }

# ---------------------------------------------------------------- uninstall: undo the newest install run
if [[ $UNINSTALL -eq 1 ]]; then
  last="$(ls -1d "$BAKROOT"/*/ 2>/dev/null | while read -r d; do if [[ -f "$d/manifest.txt" ]]; then echo "${d%/}"; fi; done | sort | tail -n1)"
  [[ -n "$last" ]] || { echo "Nothing to undo: no install manifest in $BAKROOT." >&2; exit 1; }
  echo "Undoing install run $(basename "$last") (manifest: $last/manifest.txt)"
  # Whatever is in place now is kept in its own backup dir, so the undo itself can be undone by hand.
  UNDO="$BAKROOT/undo-$TS"
  keep() { local u="$UNDO/${1#"$HOME"/}"; run mkdir -p "$(dirname "$u")"; run mv "$1" "$u"; echo "saved   $1 -> $u"; }
  tac "$last/manifest.txt" | while IFS=$'\t' read -r kind dst src; do
    case "$kind" in
      link)  # created by that run: remove it if it is still our link
        if [[ -L "$dst" && "$(readlink "$dst")" == "$src" ]]; then run rm "$dst"; echo "removed $dst"; fi ;;
      moved|unlinked)  # moved out of the way by that run: put it back
        b="$last/${dst#"$HOME"/}"
        [[ -e "$b" || -L "$b" ]] || { echo "missing backup $b, skipped" >&2; continue; }
        if [[ -e "$dst" || -L "$dst" ]]; then
          if [[ -L "$dst" && "$(readlink "$dst")" == "$SRC"/* ]]; then run rm "$dst"; else keep "$dst"; fi
        fi
        run mkdir -p "$(dirname "$dst")"; run mv "$b" "$dst"; echo "restored $dst" ;;
      settings)  # merged by that run: restore the copy taken before
        b="$last/${dst#"$HOME"/}"
        [[ -f "$b" ]] || { echo "missing backup $b, skipped" >&2; continue; }
        [[ -f "$dst" ]] && keep "$dst"
        run cp "$b" "$dst"; echo "restored $dst" ;;
      created)  # a settings file that did not exist before
        [[ -f "$dst" ]] && keep "$dst" ;;
    esac
  done
  # ~/.claude-local is ours: drop it if the undo left it empty (a used one keeps sessions and stays).
  [[ $DRY -eq 1 ]] || rmdir "$LOCAL/skills" "$LOCAL" 2>/dev/null || true
  [[ $DRY -eq 1 ]] || mv "$last/manifest.txt" "$last/manifest.undone-$TS.txt"
  echo; echo "Done. Start a new Claude Code session to load the restored config."
  exit 0
fi

# ---------------------------------------------------------------- links
declare -A MANAGED=()
# link <source> <target>: point target at source, moving anything else out of the way.
link() {
  local src="$1" dst="$2"
  MANAGED["$dst"]=1
  if [[ -L "$dst" && "$(readlink "$dst")" == "$src" ]]; then echo "ok      $dst"; return; fi
  run mkdir -p "$(dirname "$dst")"
  if [[ -e "$dst" || -L "$dst" ]]; then
    local b; b="$(bak "$dst")"
    run mkdir -p "$(dirname "$b")"; run mv "$dst" "$b"; echo "backup  $dst -> $b"; note "moved	$dst"
  fi
  run ln -s "$src" "$dst"; echo "link    $dst -> $src"; note "link	$dst	$src"
}

# Cloud mode: ~/.claude
link "$SRC/claude-code/CLAUDE.md" "$DEST/CLAUDE.md"
for f in "$HERE"/agents/*.md; do link "$SRC/claude-code/agents/$(basename "$f")" "$DEST/agents/$(basename "$f")"; done
link "$SRC/claude-code/hooks" "$DEST/hooks/claude-setup"
for s in debug orchestrate local-models; do link "$SRC/claude-code/skills/$s" "$DEST/skills/$s"; done
link "$SRC/skills/web-dev-standards" "$DEST/skills/web-dev-standards"

# Local mode: ~/.claude-local holds only what a small model can use, and never a Claude login.
link "$SRC/local/CLAUDE.md" "$LOCAL/CLAUDE.md"
link "$SRC/local/settings.json" "$LOCAL/settings.json"
link "$SRC/claude-code/hooks" "$LOCAL/hooks"
link "$SRC/local/skills/handoff" "$LOCAL/skills/handoff"
link "$SRC/claude-code/skills/debug" "$LOCAL/skills/debug"

# Commands: ~/.local/bin is on PATH on CachyOS.
for b in claude-local claude-cloud claude-bench claude-doctor claude-setup-test local-llm security-scan; do
  link "$SRC/claude-code/bin/$b" "$BIN/$b"
done
for f in "$HERE"/hooks/*.sh "$HERE"/bin/*; do [[ -x "$f" ]] || run chmod +x "$f"; done

# Links into this repo that it no longer manages (removed agents/skills/commands): move them to the backup.
for l in "$DEST/CLAUDE.md" "$DEST"/agents/* "$DEST"/skills/* "$DEST"/hooks/* "$BIN"/* "$LOCAL"/* "$LOCAL"/skills/*; do
  [[ -L "$l" && -z "${MANAGED[$l]:-}" ]] || continue
  t="$(readlink "$l")"; [[ "$t" == "$SRC"/* ]] || continue
  b="$(bak "$l")"; run mkdir -p "$(dirname "$b")"; run mv "$l" "$b"
  echo "retired $l -> $b (was $t)"; note "unlinked	$l"
done

# Node for MCP servers/plugins (npx). Claude Code doesn't load fish/bash nvm hooks, so when node isn't
# already on PATH, link the newest nvm.fish (~/.local/share/nvm) or nvm (~/.nvm) install into ~/.local/bin.
node_bin=""
for base in "${XDG_DATA_HOME:-$HOME/.local/share}/nvm" "$HOME/.nvm/versions/node"; do
  latest="$(ls -d "$base"/v* 2>/dev/null | sort -V | tail -n1 || true)"
  [[ -n "$latest" && -x "$latest/bin/node" ]] && { node_bin="$latest/bin"; break; }
done
if [[ -n "$node_bin" ]]; then
  current="$(command -v node || true)"
  if [[ -z "$current" || "$current" == "$BIN/node" ]]; then
    for b in node npm npx; do link "$node_bin/$b" "$BIN/$b"; done
  else
    echo "ok      node on PATH ($current)"
  fi
fi

# ---------------------------------------------------------------- settings
if [[ $SETTINGS -eq 1 ]]; then
  target="$DEST/settings.json"
  merged="$(python3 - "$HERE/settings.json" "$target" <<'PY'
import json, os, sys
template = json.load(open(sys.argv[1]))
current = json.load(open(sys.argv[2])) if os.path.exists(sys.argv[2]) else {}

def merge(cur, new):
    """Existing scalars win; dicts merge recursively; lists are unioned in order."""
    if isinstance(cur, dict) and isinstance(new, dict):
        out = dict(cur)
        for k, v in new.items():
            out[k] = merge(cur[k], v) if k in cur else v
        return out
    if isinstance(cur, list) and isinstance(new, list):
        out = list(cur)
        for item in new:
            if item not in out:
                out.append(item)
        return out
    return cur

out = merge(current, template)
# Migrations: the merge never removes or flips a value, so changes the redesign makes on purpose are listed here
# (docs/AUDIT-REPORT.md). Everything else the user set is left alone.
perm = out.setdefault("permissions", {})
REMOVED = {"allow": ["Bash(claude-free -p *)", "Bash(local-llm-bench *)", "Bash(claude-free *)"],
           "deny": ["Agent(council-free)", "Agent(free-worker)"]}
for k, rules in REMOVED.items():
    perm[k] = [r for r in perm.get(k, []) if r not in rules]
for ev, groups in out.get("hooks", {}).items():  # the two Stop gates merged into orchestrate-gate.sh
    out["hooks"][ev] = [g for g in groups
                        if not any(s in h.get("command", "") for h in g.get("hooks", []) for s in ("council-gate.sh", "po-gate.sh"))]
for p in ("ui-ux-pro-max@ui-ux-pro-max-skill", "claude-seo@agricidaniel-claude-seo", "searchfit-seo@synced"):
    out.setdefault("enabledPlugins", {})[p] = False  # per-project now: enable-plugins.sh design|seo
print(json.dumps(out, indent=2))
PY
)"
  if [[ -f "$target" ]] && diff -q <(jq -S . "$target") <(jq -S . <<<"$merged") >/dev/null; then
    echo "ok      $target (already contains the template)"
  elif [[ $DRY -eq 1 ]]; then
    echo "would merge into $target:"; diff <(jq -S . "$target" 2>/dev/null || echo '{}') <(jq -S . <<<"$merged") || true
  else
    if [[ -f "$target" ]]; then
      b="$(bak "$target")"; mkdir -p "$(dirname "$b")"; cp "$target" "$b"; echo "backup  $target -> $b"; note "settings	$target"
    else
      note "created	$target"
    fi
    printf '%s\n' "$merged" > "$target"; echo "merged  $target"
  fi
fi

echo
if [[ $DRY -eq 1 ]]; then echo "Dry run: nothing changed."
elif [[ -f "$BAK/manifest.txt" ]]; then echo "Done. Undo with: bash claude-code/install.sh --uninstall   (backups: $BAK)"
else echo "Done. Nothing needed changing."; fi
echo "Check: claude-doctor. Start a new Claude Code session to load the config."
