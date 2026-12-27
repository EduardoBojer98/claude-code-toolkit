#!/usr/bin/env bash
# PreToolUse hook (Bash), loaded in cloud (~/.claude) and local (~/.claude-local) mode.
# Block (exit 2, reason on stderr goes back to Claude):
#   - printing credential files or secret variables: `cat .env`, `printenv`, `source .env && echo $DB_PASS`,
#     `python -c "open('.env')"`; overwriting a .env file: `> .env`, `cp x .env`, `sed -i … .env`;
#   - a live-looking key in the command itself (checked by guard-secrets.sh);
#   - force pushes in any form, piping a download into a shell, `rm -rf` on / or the home directory.
# Ask (JSON permissionDecision "ask"): destructive git in forms the prefix permission rules miss
#   (`git -C dir reset --hard`, `cd x && git clean -fd`, `git stash drop`, `git branch -D`, …).
# Best effort, not a sandbox: the permission rules and not running unattended are the other layers.
set -uo pipefail

input="$(cat)"
command -v jq >/dev/null || exit 0
cmd="$(jq -r '.tool_input.command // ""' <<<"$input")"
[[ -n "$cmd" ]] || exit 0

"$(dirname "${BASH_SOURCE[0]}")/guard-secrets.sh" <<<"$input"
[[ $? -ne 2 ]] || exit 2

readers='(cat|less|more|head|tail|bat|batcat|strings|xxd|od|base64|grep|rg|awk|sed|cp|scp|curl|nc)'
secrets='(\.env(\.[A-Za-z0-9_-]+)?|\.ssh/id_[A-Za-z0-9_]+|\.credentials\.json|\.aws/credentials|\.npmrc|auth\.json|\.netrc|\.pgpass|server\.env|claude-free/token)'

# Template files are fine; counting/quiet matches don't print values.
check="$(sed -E -e 's/\.env\.(example|sample|dist|template)//g' \
  -e 's/(grep|rg)[[:space:]]+-[A-Za-z]*[cqlL][^;&|]*//g' <<<"$cmd")"

# A reader command whose arguments name a secret file as its own path token (not e.g. process.env).
if grep -qE "(^|[;&|[:space:]])${readers}[[:space:]]([^;&|]*[[:space:]/'\"=])?${secrets}(['\"]|[[:space:];&|]|$)" <<<"$check"; then
  echo "Blocked by guard-bash: this command would print a credential file into the conversation. Check for a variable instead (grep -q '^NAME=' .env && echo set) or ask the user." >&2
  exit 2
fi

envfile='\.env(\.[A-Za-z0-9_-]+)?(['"'"'"[:space:]);&|]|$)'
why=""
# Whole-environment dumps (bare env/printenv/export -p/declare -x).
if grep -qE '(^|[;&|[:space:]])(env|printenv)[[:space:]]*($|[;&|>])|(^|[;&|[:space:]])(export -p|declare -[xp])([[:space:]]*($|[;&|>]))' <<<"$check"; then
  why="it would print every environment variable"
# Echoing a secret-looking variable, e.g. after `source .env`.
elif grep -qiE '((echo|printf)[[:space:]][^;&|]*\$\{?|printenv[[:space:]]+)[a-z0-9_]*(key|token|secret|pass|passwd|password|credentials?)([^a-z0-9_]|$)' <<<"$check"; then
  why="it would print a secret variable"
# A script reading a .env file directly.
elif grep -qE "(python3?|node|php|ruby|perl|deno|bun)[[:space:]][^;&|]*${envfile}" <<<"$check"; then
  why="a script would read a credential file"
# Overwriting or truncating a .env file (> but not >>, tee, mv/cp onto it, sed -i).
elif grep -qE "(^|[^>])>[[:space:]]*['\"]?[^[:space:];&|]*${envfile}|(tee|mv|sed[[:space:]]+-i)[[:space:]][^;&|]*${envfile}" <<<"$check"; then
  why="it would overwrite a .env file"
fi
if [[ -n "$why" ]]; then
  echo "Blocked by guard-bash: $why. Check for a variable instead (grep -q '^NAME=' .env && echo set), or ask the user to do it." >&2
  exit 2
fi

# `git` with optional -C <dir> / -c <k=v> before the subcommand, at the start of any command in a chain.
G='(^|[;&|[:space:](])git([[:space:]]+-[Cc][[:space:]]+[^[:space:]]+)*[[:space:]]+'
E='([[:space:];&|)]|$)'
home='(/|/\*|~|~/|~/\*|"?\$HOME"?|"?\$HOME/"?|"?\$HOME/\*"?|"?\$\{HOME\}"?)'
if grep -qE "${G}push[[:space:]]([^;&|]*[[:space:]])?(-f|--force|--force-with-lease|--force-if-includes)([=[:space:];&|]|$)|${G}push[[:space:]][^;&|]*[[:space:]]\+[^[:space:];&|]" <<<"$cmd"; then
  why="force pushes rewrite shared history; only the user does that"
elif grep -qE '(curl|wget)[^;&|]*\|[[:space:]]*(sudo[[:space:]]+)?(ba|z|fi|da)?sh([[:space:];&|]|$)|eval[[:space:]]+"?\$\((curl|wget)' <<<"$cmd"; then
  why="it would run a downloaded script without anyone reading it; save it to a file and show it to the user first"
elif grep -qE "(^|[;&|[:space:]])(sudo[[:space:]]+)?rm[[:space:]]+(-[A-Za-z-]+[[:space:]]+)*${home}${E}" <<<"$cmd"; then
  why="it would delete the root or home directory"
fi
if [[ -n "$why" ]]; then
  echo "Blocked by guard-bash: $why." >&2
  exit 2
fi

ask=""
if grep -qE "${G}(reset[[:space:]][^;&|]*--hard|clean[[:space:]]+(-[A-Za-z]*[fx][A-Za-z]*|--force)|checkout[[:space:]]+(--[[:space:]]|\.${E}|-f${E}|--force)|branch[[:space:]]([^;&|]*[[:space:]])?(-D|--delete[[:space:]]+--force|--force[[:space:]]+--delete|-d[[:space:]]+-f)|stash[[:space:]]+(drop|clear)|switch[[:space:]]([^;&|]*[[:space:]])?(-f|--force|--discard-changes)${E}|rebase|filter-branch|filter-repo|update-ref[[:space:]]+-d|reflog[[:space:]]+expire|gc[[:space:]][^;&|]*--prune)" <<<"$cmd"; then
  ask="this git command can discard uncommitted work or history"
elif grep -qE "${G}restore[[:space:]]" <<<"$cmd" && ! grep -qE "${G}restore[[:space:]]+--staged[[:space:]]+[^-]" <<<"$cmd"; then
  ask="git restore discards uncommitted changes"
fi
if [[ -n "$ask" ]]; then
  jq -nc --arg r "guard-bash: $ask. Confirm only if that is intended." \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "ask", permissionDecisionReason: $r}}'
fi
exit 0
