# Harness

How work gets done in this repo, by the author and by AI agents. It is plain
files on purpose: any agent, or a person, can read it and continue the work.

| File | What it holds |
|---|---|
| [`../AGENTS.md`](../AGENTS.md) | The rules: who writes what, what needs approval |
| [`STATE.md`](STATE.md) | Where the project is now, what is next, known gaps |
| [`../docs/DESIGN.md`](../docs/DESIGN.md) | Decisions: what, alternatives, trade-off, source |
| [`FACTS.md`](FACTS.md) | Measured data, each with its source |
| [`ledger.jsonl`](ledger.jsonl) | One line per finished task |
| [`LEARN.md`](LEARN.md) | What the author wants to learn or answer at the end |
| `plans/` | Plans for work that takes more than one task |
| [`gates.sh`](gates.sh) | The checks that must pass before a task is done |

The [learning log](../docs/LEARNING_LOG.md) stays the author's own diary. The
harness links to it and does not replace it.

## The loop

1. **Recall.** Read `STATE.md` and the active plan. Look up related decisions and facts.
2. **Brief.** State the goal, who writes what, and how we will know it is done.
3. **Build.** The agent writes the code and its tests.
4. **Gates.** Run `harness/gates.sh`. Read the output, do not trust a summary.
5. **Review.** The author checks it.
6. **Record.** Add a ledger line, update `STATE.md`, and add new decisions and facts.
7. **Stop.** The author reviews and commits.

## Recording rules

- Every decision and fact names its source: a commit, a file or a command.
- Write "not recorded" when something is unknown. Never fill a gap with a guess.
- Record negative results too.
- This repo is public: no secrets, personal data or private paths.

## Ledger fields

`date`, `task`, `commits`, `author_wrote`, `agent_wrote`, `gates`
(`pass`, `fail` or `not recorded`), `minutes` (the author's time, or `null`), `notes`.
