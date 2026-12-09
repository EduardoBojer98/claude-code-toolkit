#!/usr/bin/env bash
# Run in the task work dir. Exit 0 = pass. answer.txt holds the final reply.
set -u
[ "$(jq .server.port config/services/api.json)" = 4000 ] && [ "$(jq .port config/web.json)" = 8080 ] && [ "$(git diff --name-only HEAD | wc -l)" -eq 1 ]
