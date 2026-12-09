#!/usr/bin/env bash
# Stop hook for /orchestrate (replaces council-gate.sh and po-gate.sh). While .orchestrate/status at the git root
# is planning|running|verifying, Claude may not finish. status done is re-checked: every acceptance criterion in
# .orchestrate/project.md ticked and .orchestrate/evidence/final.md present. approved, waiting-user,
# waiting-agents, escalated (or no .orchestrate/) pass.
# Cap: ORCHESTRATE_MAX_BLOCKS (default 8) blocks in a row, reset on any allowed stop; then status becomes
# escalated and the stop is allowed, so a stuck loop always ends. stop_hook_active is ignored on purpose:
# honouring it would allow only one round.
set -uo pipefail

input="$(cat)"
command -v jq >/dev/null || exit 0
cwd="$(jq -r '.cwd // empty' <<<"$input" 2>/dev/null)"
[[ -n "$cwd" ]] || cwd="$PWD"
root="$(git -C "$cwd" rev-parse --show-toplevel 2>/dev/null || echo "$cwd")"
dir="$root/.orchestrate"
[[ -f "$dir/status" ]] || exit 0

status="$(tr -d '[:space:]' < "$dir/status")"
reason=""
case "$status" in
  planning|running|verifying)
    reason="Orchestrate gate: the run is still $status (.orchestrate/status). Keep going: next task, its check, review, or final acceptance. Review loop: finish only when the reviewer says APPROVE (set status to approved). To wait for agents set waiting-agents; to ask the user set waiting-user; if stuck set escalated and report the open items." ;;
  done)
    open="$(grep -cE '^[[:space:]]*- \[ \]' "$dir/project.md" 2>/dev/null)"
    if [[ "${open:-0}" -gt 0 ]]; then
      reason="Orchestrate gate: status is done but $open acceptance criteria in .orchestrate/project.md are unchecked. Prove each one (rerun its check, save evidence) or set status back to running."
    elif [[ ! -s "$dir/evidence/final.md" ]]; then
      reason="Orchestrate gate: status is done but .orchestrate/evidence/final.md is missing. Run final acceptance and write it."
    fi ;;
esac

if [[ -z "$reason" ]]; then
  rm -f "$dir/blocks"
  exit 0
fi

blocks="$(cat "$dir/blocks" 2>/dev/null || echo 0)"
[[ "$blocks" =~ ^[0-9]+$ ]] || blocks=0
if (( blocks >= ${ORCHESTRATE_MAX_BLOCKS:-8} )); then
  printf 'escalated\n' > "$dir/status"
  rm -f "$dir/blocks"
  exit 0
fi
echo $(( blocks + 1 )) > "$dir/blocks"
jq -n --arg r "$reason" '{decision: "block", reason: $r}'
