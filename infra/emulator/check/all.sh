#!/bin/bash
# Runs every check at the same time. Needs the emulator (see ../compose.yml). Takes under a minute.
cd "$(dirname "$0")" || exit 1
logs=$(mktemp -d); trap 'rm -rf "$logs"' EXIT
checks=(queue alarm routing service); pids=(); failed=0
for c in "${checks[@]}"; do ./"$c".sh >"$logs/$c" 2>&1 & pids+=($!); done
for i in "${!checks[@]}"; do
    if wait "${pids[$i]}"; then result=pass; else result=FAIL; failed=1; fi
    echo "== ${checks[$i]}: $result"; cat "$logs/${checks[$i]}"
done
exit $failed
