# State

Updated: 2027-01-02

## Continue here
Feature 1 of [plans/ui.md](plans/ui.md) (tags) is finished. Feature 2 (evidence in results) has started.

1. `ui/tags-everywhere` is merged into `release/ui` (pull request #7). Decisions D111 to D114 still need the author's review.
2. `ui/evidence-formulas` is merged into `release/ui` (pull request #8). **Author:** review the pull request of `ui/evidence-sentence` and
   merge it into `release/ui`. Start with `src/search/sentences.ts` and `src/routes/sentences.ts`. Decisions D117 to D122.
   **Important, next:** good marks for very short searches, its own card: [plans/short-searches.md](plans/short-searches.md).
   Then `ui/evidence-cards`. Postponed questions and topics to learn are in [LEARN.md](LEARN.md).
3. `main` has everything up to the monitor. `release/ui` goes into `main` in one pull request when the features are done.

To run it again after a restart, each in its own terminal: `docker compose up -d db`, `ollama serve`,
`cd ml && uvicorn main:app --port 8001`, `npm run dev`, `npm --prefix web run dev` (http://localhost:5173) and, if wanted,
`npm run monitor` (http://localhost:3100).

## Works today
- PostgreSQL 17 with pgvector (300 papers loaded on 2026-12-30), embedding service, arXiv loader, Docker Compose
- `GET /search` on those papers, and ingestion through a queue: `npm run queue`, `npm run worker`
- Two embedding models to choose from, `EMBEDDING_MODEL` in the ML service, switched with `npm run embed`
- Suggestions while typing: `GET /suggest/authors` and `GET /suggest/categories`
- Metadata, filters (category, author, years) and search by author name or arXiv id
- The license of each paper: `npm run licenses`. 151 of 305 allow full text.
- Users add papers by arXiv link: `POST /papers`, checked by `npm run lookup`
- `GET /search/keyword` and `GET /search/vector`
- Evaluation on SciFact: `npm run eval`
- `POST /rerank` in the ML service, checked with the real model

- JSON logs with one request id across the API and the ML service, `/health/live`, `/health/ready`

- Search in the full text of 145 open papers, checked with `npm run eval:fulltext`. Results show the section that matched.
- Tags in Search and Ask: `@` or `author:`, `topic:` and `year:`, or a click on an author or topic in a result
- Formulas in titles and sections are drawn, with Temml or KaTeX (`MATH_RENDERER`)
- The sentence closest to the search is marked in results: `POST /search/sentences`
- A page in `web/`: search, ask, add a paper and status, with keys for everything and the real time of each stage
- Chat with sources: `POST /chat`, from abstracts and sections, each number cites one exact text, answers checked with `npm run eval:chat`

- A monitor that shows what is at work: `npm run monitor`, [plans/monitor.md](plans/monitor.md)

- AWS Emulator in `infra/emulator`, with checks in `infra/emulator/check`

- AWS infrastructure for Ireland and Frankfurt in CDK, deployed to the emulator with stand-in servers: `infra/README.md`

- ML image with the embedding model inside: starts without a network, same search quality
- Floods: model work waits in a queue with priorities, and AWS WAF limits each address (rules in CDK)
- Outages: 503 without details when the database is down; searches skip an ML service that keeps failing

## Partly checked
- The new `api` health check in `docker-compose.yml` was not run in Docker

## Direction
Since 2026-12-30: a portfolio project. All arXiv abstracts, two AWS regions in AWS Emulator, chat with
sources, search designed for 99.99%. Plan: [plans/platform.md](plans/platform.md).
Regions are in the European Union. Interesting conversations are kept privately, after chat exists:
[plans/conversations.md](plans/conversations.md).

## Next
- The UI, see "Continue here". The plan: tags and answers that show their evidence, on their own branches, [plans/ui.md](plans/ui.md)
0. Slice 7 of the platform plan: metrics, traces and dashboard. The scale test (slice 6) is postponed.
1. **Author:** review the code and the decisions D26 to D30, D36 to D38 and D44 to D54 and D56 to D59 and D62 to D64 and D66 to D68 and D70 to D122
2. Check the meaning of chat answers, not only their numbers. Search quality on our own papers is not measured either.
3. **Author:** keep, replace or remove the reranker. None of six gave a confirmed gain (see `FACTS.md`).
4. Final evaluation on SciFact test, once, after the review
5. **Author:** learning log entry

## Known gaps
- Answers with tags have no test questions yet. With few papers left, the model can have too little to answer from.
- The link to Ask in the top menu drops the tags of a search. The key `a` keeps them.
- The number next to a suggestion counts all papers, not those that the other tags leave. Two tags together can find nothing.
- "Lukasz" does not find "Łukasz", nor o for ø or ae for æ: only accents are ignored. A fix also needs `npm run backfill`.
- New papers have no license until `npm run licenses` runs again. Nothing runs it on AWS yet.
- A license belongs to the newest version of a paper, so the full text must come from that version too
- Chat answers can cite the right paper and still misstate it, and `npm run eval:chat` does not see that (`FACTS.md`)
- The chat runs on a laptop only: no Bedrock, not in Docker Compose, and the page is not in the AWS stacks
- The marked sentence helps with questions, and less with searches of one to three words: some of those marks say little ([card](plans/short-searches.md))
- The firewall rules are checked in the template only, never with real traffic
- The sentence model is downloaded on first use, also in Docker, and that first search shows no mark if it takes over 5 s
- A formula that the renderer cannot read, or that was cut in half, appears as LaTeX source
- Formulas were not tried with a real screen reader, nor on the sections of our own papers
- The chat has no memory: a follow-up question must be complete by itself
- `chunks.embedding` and `chunks.embedding_model` are unused since migration 005. Dropping them needs the author's OK.
- While a new model gets its vectors, search gives keyword results only
- HNSW indexes take at most 2,000 dimensions, so larger models would need `halfvec`
- The WAF limits are guesses, and people behind one shared address share them. Outside AWS there is no limit per address.
- `docs/infrastructure.svg` does not show the WAF yet
- Each search by name goes through all papers in memory, like the BM25 index. Both must change for large collections.
- A running API shows the metadata from a backfill only after new papers arrive or a restart
- `GET /search/keyword` uses `ts_rank` and requires every word to match. `/search` uses BM25.
- In Docker the ML service has no GPU, and the reranker model is not kept if its volume is removed
- Open from step 2 of the learning log: review distance metrics and their performance
