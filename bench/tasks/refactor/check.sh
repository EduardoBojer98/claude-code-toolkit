#!/usr/bin/env bash
# Run in the task work dir. Exit 0 = pass. answer.txt holds the final reply.
set -u
git diff --quiet HEAD -- test.js && node test.js | grep -qx ok && [ "$(grep -c "toFixed" money.js)" -eq 1 ]
