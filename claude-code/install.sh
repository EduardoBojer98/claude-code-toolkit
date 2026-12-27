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
# Safeguards: a preflight (clean checkout, every link source, valid JSON, every hook command of ours) aborts before
# any change; a verified snapshot is written first; any error or a failed postflight rolls the run back.
set -Eeuo pipefail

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
    -h|--help) sed -n '2,15p' "$0"; exit 0 ;;
    *) echo "Unknown option: $a" >&2; exit 1 ;;
  esac
done

[[ "$SRC" == "$REPO" || $DRY -eq 1 ]] || { echo "CLAUDE_SETUP_LINK_ROOT is for --dry-run previews only." >&2; exit 1; }

for dep in python3 jq git sha256sum; do
  command -v "$dep" >/dev/null || { echo "Missing $dep (CachyOS: sudo pacman -S $dep)." >&2; exit 1; }
done

run() { if [[ $DRY -eq 1 ]]; then echo "would: $*"; else "$@"; fi; }
note() { [[ $DRY -eq 1 ]] || { mkdir -p "$BAK"; printf '%s\n' "$*" >> "$BAK/manifest.txt"; }; }

# hooks_check <settings.json> <config dir> [<from> <to>]: every hook command of ours (claude-setup hooks) must
# resolve to an existing script, executable unless run through an interpreter. <from>/<to> maps a path that
# will exist after the install (the hooks link) to where it points, so the check can run before any change.
hooks_check() {
  python3 - "$@" <<'PY'
import json, os, shlex, sys
f, cfg = sys.argv[1], sys.argv[2]
frm, to = (sys.argv[3], sys.argv[4]) if len(sys.argv) > 4 else (None, None)
try:
    s = json.load(open(f))
except FileNotFoundError:
    sys.exit(0)
except Exception as e:
    print(f"  {f}: invalid JSON ({e})"); sys.exit(1)
bad = 0
for ev, groups in (s.get("hooks") or {}).items():
    for g in groups:
        for h in g.get("hooks", []):
            c = h.get("command", "")
            if "/hooks/claude-setup/" not in c and "$CLAUDE_CONFIG_DIR/hooks/" not in c:
                continue  # not ours (third-party hooks guard themselves)
            toks = shlex.split(c)
            p = next(t for t in toks if "/hooks/" in t).replace("$CLAUDE_CONFIG_DIR", cfg).replace("$HOME", os.environ["HOME"])
            p = os.path.expanduser(p)
            if frm and p.startswith(frm + "/"):
                p = to + p[len(frm):]
            interp = toks[0] in ("python3", "bash", "sh", "node")
            if not os.path.isfile(p) or not (interp or os.access(p, os.X_OK)):
                print(f"  {ev}: {c} -> {p} is missing or not executable"); bad += 1
sys.exit(1 if bad else 0)
PY
}

# ---------------------------------------------------------------- undo one install run (uninstall and rollback)
undo() {  # <backup dir of the run>
  local last="$1" UNDO="$BAKROOT/undo-$TS"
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
      dir)  # created by that run: remove it if it is empty again
        [[ $DRY -eq 1 ]] || rmdir "$dst" 2>/dev/null || true ;;
    esac
  done
  [[ $DRY -eq 1 ]] || mv "$last/manifest.txt" "$last/manifest.undone-$TS.txt"
}

if [[ $UNINSTALL -eq 1 ]]; then
  last="$(ls -1d "$BAKROOT"/*/ 2>/dev/null | while read -r d; do if [[ -f "$d/manifest.txt" ]]; then echo "${d%/}"; fi; done | sort | tail -n1)"
  [[ -n "$last" ]] || { echo "Nothing to undo: no install manifest in $BAKROOT." >&2; exit 1; }
  echo "Undoing install run $(basename "$last") (manifest: $last/manifest.txt)"
  undo "$last"
  echo; echo "Done. Start a new Claude Code session to load the restored config."
  exit 0
fi

# ---------------------------------------------------------------- plan: every link this install manages
PLAN=()  # "source<TAB>target"
p() { PLAN+=("$1"$'\t'"$2"); }
p "$SRC/claude-code/CLAUDE.md" "$DEST/CLAUDE.md"
for f in "$HERE"/agents/*.md; do p "$SRC/claude-code/agents/$(basename "$f")" "$DEST/agents/$(basename "$f")"; done
p "$SRC/claude-code/hooks" "$DEST/hooks/claude-setup"
for s in debug orchestrate local-models switch-account website-qa; do p "$SRC/claude-code/skills/$s" "$DEST/skills/$s"; done
p "$SRC/skills/web-dev-standards" "$DEST/skills/web-dev-standards"
# Local mode: ~/.claude-local holds only what a small model can use, and never a Claude login.
p "$SRC/local/CLAUDE.md" "$LOCAL/CLAUDE.md"
p "$SRC/local/settings.json" "$LOCAL/settings.json"
p "$SRC/claude-code/hooks" "$LOCAL/hooks"
p "$SRC/local/skills/handoff" "$LOCAL/skills/handoff"
p "$SRC/claude-code/skills/debug" "$LOCAL/skills/debug"
# Commands: ~/.local/bin is on PATH on CachyOS.
for b in claude-local claude-cloud claude-bench claude-doctor claude-setup-test claude-desktop-sync local-llm security-scan open-higgsfield; do
  p "$SRC/claude-code/bin/$b" "$BIN/$b"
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
    for b in node npm npx; do p "$node_bin/$b" "$BIN/$b"; done
  else
    echo "ok      node on PATH ($current)"
  fi
fi

# The checkout the current links point into (differs from SRC when moving between checkouts, e.g. worktree → main).
OLD_SRC="$(readlink "$DEST/hooks/claude-setup" 2>/dev/null || true)"; OLD_SRC="${OLD_SRC%/claude-code/hooks}"
[[ -z "$OLD_SRC" || "$OLD_SRC" == "$SRC" ]] || echo "note    links point into $OLD_SRC now; this run re-points them to $SRC"

# ---------------------------------------------------------------- settings (computed now, written later)
merged=""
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
# A `!` exception only works after the rule it relaxes, and the union above keeps the user's old order.
perm["deny"].sort(key=lambda r: "(!" in r)
for ev, groups in out.get("hooks", {}).items():  # the two Stop gates merged into orchestrate-gate.sh
    out["hooks"][ev] = [g for g in groups
                        if not any(s in h.get("command", "") for h in g.get("hooks", []) for s in ("council-gate.sh", "po-gate.sh"))]
plugins = out.setdefault("enabledPlugins", {})
for p in ("searchfit-seo@synced", "cloudflare@claude-plugins-official",  # per project via enable-plugins.sh
          "claude-seo@agricidaniel-claude-seo", "shopify-ai-toolkit@claude-plugins-official",
          "wordpress-official-agent-skills@wordpress-official-agent-skills"):
    plugins[p] = False
for p in ("last30days@last30days-skill", "motionsites-web-builder@motionsites", "mattpocock-skills@claude-plugins-official"):
    if p in plugins:  # dropped from the setup: off until the user uninstalls it
        plugins[p] = False
print(json.dumps(out, indent=2))
PY
)" || { echo "ABORT: could not merge settings (is $target valid JSON?). Nothing changed." >&2; exit 1; }
fi

# ---------------------------------------------------------------- preflight: abort before any change
fails=()
if [[ -n "$(git -C "$REPO" status --porcelain 2>/dev/null)" ]] || ! git -C "$REPO" rev-parse -q --verify HEAD >/dev/null 2>&1; then
  msg="$REPO is not a clean git checkout at a commit (links would serve uncommitted files)"
  if [[ $DRY -eq 1 || -n "${CLAUDE_SETUP_ALLOW_DIRTY:-}" ]]; then echo "warn    $msg"; else fails+=("$msg"); fi
fi
for e in "${PLAN[@]}"; do
  s="${e%%$'\t'*}"; c="${s/#"$SRC"/$REPO}"   # in a preview the content is in REPO
  [[ -e "$c" ]] || fails+=("link source missing: $c")
done
for j in "$HERE/settings.json" "$REPO/local/settings.json"; do jq -e . "$j" >/dev/null 2>&1 || fails+=("invalid JSON: $j"); done
if [[ -n "$merged" ]]; then
  printf '%s\n' "$merged" > "${TMPDIR:-/tmp}/claude-setup-merged.$$.json"
  hc="$(hooks_check "${TMPDIR:-/tmp}/claude-setup-merged.$$.json" "$DEST" "$DEST/hooks/claude-setup" "$REPO/claude-code/hooks")" \
    || fails+=("hooks in the merged ~/.claude/settings.json would not resolve:"$'\n'"$hc")
  rm -f "${TMPDIR:-/tmp}/claude-setup-merged.$$.json"
fi
hc="$(hooks_check "$REPO/local/settings.json" "$LOCAL" "$LOCAL/hooks" "$REPO/claude-code/hooks")" \
  || fails+=("hooks in local/settings.json would not resolve:"$'\n'"$hc")
echo "before: hooks in $DEST/settings.json: $(hooks_check "$DEST/settings.json" "$DEST" >/dev/null 2>&1 && echo ok || echo 'BROKEN (this run repairs them)')"
if [[ ${#fails[@]} -gt 0 ]]; then
  echo "ABORT: preflight failed, nothing changed:" >&2; printf '  - %s\n' "${fails[@]}" >&2; exit 1
fi
echo "preflight ok: ${#PLAN[@]} link sources, settings JSON, hook commands"

# ---------------------------------------------------------------- snapshot: a verified copy before any change
if [[ $DRY -eq 0 ]]; then
  mkdir -p "$BAK/snapshot"
  # Every link in the managed places, with its target (no credentials, no file contents besides settings.json).
  for d in "$DEST" "$DEST/agents" "$DEST/skills" "$DEST/hooks" "$LOCAL" "$LOCAL/skills" "$BIN"; do
    if [[ -d "$d" ]]; then find "$d" -maxdepth 1 -type l -printf '%p\t%l\n'; fi
  done | sort > "$BAK/snapshot/links.tsv"
  [[ -f "$DEST/settings.json" ]] && cp "$DEST/settings.json" "$BAK/snapshot/settings.json"
  (cd "$BAK/snapshot" && sha256sum -- * > SHA256SUMS && sha256sum -c --quiet SHA256SUMS) \
    || { echo "ABORT: snapshot in $BAK/snapshot did not verify. Nothing changed." >&2; exit 1; }
  [[ ! -f "$DEST/settings.json" ]] || cmp -s "$DEST/settings.json" "$BAK/snapshot/settings.json" \
    || { echo "ABORT: settings snapshot differs from the original. Nothing changed." >&2; exit 1; }
  echo "snapshot $BAK/snapshot ($(wc -l < "$BAK/snapshot/links.tsv") links, settings.json, SHA256SUMS verified)"
  rollback() {
    trap - ERR
    echo "ROLLBACK: $1" >&2
    [[ -f "$BAK/manifest.txt" ]] && undo "$BAK" >&2
    echo "Rolled back. Snapshot kept in $BAK/snapshot." >&2
    exit 1
  }
  trap 'rollback "command failed at line $LINENO"' ERR
fi

# ---------------------------------------------------------------- apply links
declare -A MANAGED=()
link() {  # <source> <target>: point target at source, moving anything else out of the way
  local src="$1" dst="$2"
  MANAGED["$dst"]=1
  if [[ -L "$dst" && "$(readlink "$dst")" == "$src" ]]; then echo "ok      $dst"; return; fi
  local d new=()
  for d in "$(dirname "$dst")" "$(dirname "$(dirname "$dst")")"; do [[ -d "$d" ]] || new=("$d" "${new[@]}"); done
  run mkdir -p "$(dirname "$dst")"
  for d in "${new[@]}"; do note "dir	$d"; done  # parents first, so undo (in reverse) removes children first
  if [[ -e "$dst" || -L "$dst" ]]; then
    local b; b="$(bak "$dst")"
    run mkdir -p "$(dirname "$b")"; run mv "$dst" "$b"; echo "backup  $dst -> $b"; note "moved	$dst"
  fi
  run ln -s "$src" "$dst"; echo "link    $dst -> $src"; note "link	$dst	$src"
}
for e in "${PLAN[@]}"; do link "${e%%$'\t'*}" "${e#*$'\t'}"; done
for f in "$HERE"/hooks/*.sh "$HERE"/hooks/*.py "$HERE"/bin/*; do [[ -x "$f" ]] || run chmod +x "$f"; done

# Links into this checkout (or the one the links pointed into before) that this install no longer manages:
# removed agents/skills/commands. Move them to the backup.
for l in "$DEST/CLAUDE.md" "$DEST"/agents/* "$DEST"/skills/* "$DEST"/hooks/* "$BIN"/* "$LOCAL"/* "$LOCAL"/skills/*; do
  [[ -L "$l" && -z "${MANAGED[$l]:-}" ]] || continue
  t="$(readlink "$l")"; [[ "$t" == "$SRC"/* || ( -n "$OLD_SRC" && "$t" == "$OLD_SRC"/* ) ]] || continue
  b="$(bak "$l")"; run mkdir -p "$(dirname "$b")"; run mv "$l" "$b"
  echo "retired $l -> $b (was $t)"; note "unlinked	$l"
done

# ---------------------------------------------------------------- write settings
if [[ -n "$merged" ]]; then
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

# ---------------------------------------------------------------- postflight: roll back unless all is in place
if [[ $DRY -eq 0 ]]; then
  bad=()
  for e in "${PLAN[@]}"; do
    s="${e%%$'\t'*}"; d="${e#*$'\t'}"
    [[ -L "$d" && "$(readlink "$d")" == "$s" && -e "$d" ]] || bad+=("link $d does not resolve to $s")
  done
  for d in "$DEST" "$DEST/agents" "$DEST/skills" "$DEST/hooks" "$LOCAL" "$LOCAL/skills" "$BIN"; do
    while IFS= read -r l; do
      t="$(readlink "$l")"
      if [[ "$t" == "$SRC"/* || ( -n "$OLD_SRC" && "$t" == "$OLD_SRC"/* ) ]]; then bad+=("dangling link into the repo: $l -> $t"); fi
    done < <([[ -d "$d" ]] && find "$d" -maxdepth 1 -xtype l || true)
  done
  hc="$(hooks_check "$DEST/settings.json" "$DEST")" || bad+=("hooks in $DEST/settings.json:"$'\n'"$hc")
  hc="$(hooks_check "$LOCAL/settings.json" "$LOCAL")" || bad+=("hooks in $LOCAL/settings.json:"$'\n'"$hc")
  [[ ${#bad[@]} -eq 0 ]] || rollback "postflight failed:"$'\n'"$(printf '  - %s\n' "${bad[@]}")"
  trap - ERR
  echo "postflight ok: links resolve, hook commands (Stop included) resolve in both configs"
fi

# A run that changed nothing keeps no backup dir (only its own snapshot was in it).
[[ $DRY -eq 1 || -f "$BAK/manifest.txt" ]] || rm -r "$BAK"
echo
if [[ $DRY -eq 1 ]]; then echo "Dry run: nothing changed."
elif [[ -f "$BAK/manifest.txt" ]]; then echo "Done. Undo with: bash claude-code/install.sh --uninstall   (backups: $BAK)"
else echo "Done. Nothing needed changing."; fi
echo "Check: claude-doctor. Start a new Claude Code session to load the config."
