#!/usr/bin/env bash
# Run in the task work dir. Exit 0 = pass. answer.txt holds the final reply.
set -u
grep -qiE "sql ?injection" answer.txt && grep -qiE "xss|cross.site|htmlspecialchars|escap" answer.txt && grep -qE "\b(4|5)\b" answer.txt && git diff --quiet HEAD -- login.php
