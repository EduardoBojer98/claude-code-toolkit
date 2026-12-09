#!/usr/bin/env bash
# Run in the task work dir. Exit 0 = pass. answer.txt holds the final reply.
set -u
grep -q "cli.js" answer.txt && grep -q "server.js" answer.txt && grep -qE "8080" answer.txt
