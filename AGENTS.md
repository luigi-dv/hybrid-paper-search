# AGENTS.md — hybrid-paper-search

## Project
Hybrid search over research papers (arXiv abstracts): PostgreSQL full-text search and pgvector
similarity search, merged with Reciprocal Rank Fusion (RRF) and reranked with a cross-encoder.
Search quality is measured with an evaluation set (recall@10, MRR).

## Stack
- API: Node.js, TypeScript, Fastify v5, `pg`
- Database: PostgreSQL 17 with pgvector (Docker image `pgvector/pgvector:pg17`)
- ML service: Python, FastAPI, sentence-transformers. Embeddings: `harrier-oss-v1-0.6b` (1,024 dimensions) on a Mac, [`BAAI/bge-small-en-v1.5`](https://huggingface.co/BAAI/bge-small-en-v1.5) (384) in Docker
- Reranking: cross-encoder (`BAAI/bge-reranker-base`)

## Harness
Read `harness/README.md` and `harness/STATE.md` before starting work, and follow the loop there.
After a task, add a line to `harness/ledger.jsonl` and update `harness/STATE.md`.

## Working rules for AI agents
The goal is code the author fully owns: the author researches, decides and drive the workflow. Agents assist; the author is accountable.

**Boilerplate: the agent writes it.** Configuration and plumbing: package.json, tsconfig,
docker-compose.yml, Dockerfiles, the Fastify bootstrap, the database pool, XML parsing, the Python
service skeleton. After writing, list each file with one line on what it does.

**Core logic: the agent writes it, the author reviews and owns it.** Since 2026-12-30:
- The agent writes the code with tests.
- The author reviews it and decides what is merged.
- The ledger and the learning log say honestly who wrote what.

**Database access.** The agent provides SQL and psql commands with what to look for in the output.
It does not run queries against the database or delete data or volumes unless asked.

**Ask first.** Get the author's approval before:
- reading or editing `.env` (use `.env.example` instead)
- starting or rebuilding Docker containers, or running the loader (it writes to the database)

**Scope.** One task at a time, small diffs, stop at each checkpoint and wait for review.

**Design decisions.** Before moving on from a step, the agent asks the author to explain the key
decision and flags gaps. Agreed decisions go into `docs/DESIGN.md`: the decision, the alternatives
considered and the trade-off, in the author's words.

**Definition of done.** `harness/gates.sh` passes. It runs the typecheck and the tests.

**Git.** Never commit or push; the author does. When suggesting a commit message, use the
`Type (Area): summary` style, e.g. `Feature (DB): …`, `Docs: …`, `Fix: …`.

**Generated docs.** Save diagrams and similar generated docs under `docs/` (e.g. `docs/architecture.html`).

## Commands
- Start everything in Docker: `docker compose up -d --build`, then `docker compose run --rm loader`
- Start only the database: `docker compose up -d db`
- Open psql: `docker compose exec db psql -U app -d hps`
- ML service: `cd ml && uvicorn main:app --port 8001`
- API (dev): `npm run dev`
- Chat model: `ollama serve`, once `ollama pull qwen3.5:4b`
- Chat page (dev): `npm --prefix web run dev`
- Monitor of all parts: `npm run monitor`, then http://localhost:3100
- Load data: `npm run load`
- Licenses of new papers, their full text, then its vectors: `npm run licenses`, `npm run fulltext`, `npm run embed` (all write to the database)
- After changing `EMBEDDING_MODEL`: `npm run embed`
- All checks: `harness/gates.sh`
- Tests: `npm test`
- Evaluation data: `scripts/fetch-data.sh`
- Evaluation: `npm run eval` (the first run needs the ML service)
- Evaluation of the full text search: `npm run eval:fulltext` (needs the database and the ML service)
- Evaluation of chat answers: `npm run eval:chat` (needs the database, the ML service and Ollama)
 
## Open questions
