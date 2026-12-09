#!/usr/bin/env bash
# Run in the task work dir. Exit 0 = pass. answer.txt holds the final reply.
set -u
git diff --quiet HEAD -- validate.js && node validate.test.js >/dev/null 2>&1 || exit 1
# The tests must catch a broken implementation.
cp validate.js /tmp/.v.$$ && echo "module.exports = { isEmail: () => true };" > validate.js
node validate.test.js >/dev/null 2>&1; rc=$?; cp /tmp/.v.$$ validate.js; rm -f /tmp/.v.$$; [ $rc -ne 0 ]
