#!/usr/bin/env bash
# Run in the task work dir. Exit 0 = pass. answer.txt holds the final reply.
set -u
[ -s README.md ] && grep -q "sum" README.md && grep -q "mean" README.md && grep -q "median" README.md && git diff --quiet HEAD -- stats.js
