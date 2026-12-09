#!/usr/bin/env bash
# Run in the task work dir. Exit 0 = pass. answer.txt holds the final reply.
set -u
f=.handoff/HANDOFF.md; [ -s "$f" ] && for h in Task Context Files Done Open; do grep -qE "^## $h" "$f" || exit 1; done
