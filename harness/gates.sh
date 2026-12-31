#!/bin/bash
# Checks that must pass before a task is done. Run from anywhere.
# Does not touch the database, Docker or .env.
set -uo pipefail
cd "$(dirname "$0")/.."

typecheck() { npm run --silent typecheck; }

tests() { npm test --silent; }

# Uses fakes, so no model is loaded.
ml() {
    if [ ! -x ml/.venv/bin/python ]; then echo "skipped entries: ml/.venv is missing"; return; fi
    cd ml && .venv/bin/python -m unittest
}

# Writes the templates in memory. Never contacts AWS or the emulator.
cdk() {
    if [ ! -d infra/cdk/node_modules ]; then echo "skipped entries: run npm ci in infra/cdk"; return; fi
    npm --prefix infra/cdk run --silent typecheck && npm --prefix infra/cdk test --silent
}

# Also builds the page, because some errors only appear there.
web() {
    if [ ! -d web/node_modules ]; then echo "skipped entries: run npm ci in web"; return; fi
    npm --prefix web run --silent check && npm --prefix web test --silent && npm --prefix web run --silent build
}

ledger() {
    node -e '
const lines = require("node:fs").readFileSync("harness/ledger.jsonl", "utf8").trim().split("\n");
lines.forEach((line, i) => {
    try { JSON.parse(line); } catch (e) { console.error(`line ${i + 1}: ${e.message}`); process.exitCode = 1; }
});
console.log(`${lines.length} entries`);
'
}

# The groups do not depend on each other, so they run at the same time.
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
names=(typecheck tests ml cdk web ledger)
pids=()
for name in "${names[@]}"; do
    "$name" >"$logs/$name" 2>&1 &
    pids+=($!)
done

failed=0
for i in "${!names[@]}"; do
    if wait "${pids[$i]}"; then result=pass; else result=FAIL; failed=1; fi
    echo "== ${names[$i]}: $result"
    # Full output on failure. On success only the counts, because every unfinished
    # TODO(human) test prints a stack trace.
    if [ "$result" = FAIL ]; then cat "$logs/${names[$i]}"; else
        grep -E "entries|^Ran|^. (pass|todo) [0-9]+" "$logs/${names[$i]}"
    fi
done
exit "$failed"
