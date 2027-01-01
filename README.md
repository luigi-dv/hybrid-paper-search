# hps — Hybrid Paper Search

A search service for research papers. It loads arXiv abstracts into PostgreSQL and
searches them by keywords (BM25), by meaning (vector search), or with both merged
into one ranking, with an optional reranker on top.

I am building this project to learn, and to show how I build a TypeScript backend
on PostgreSQL with a small Python service for the machine learning part.

I keep a [learning log](docs/LEARNING_LOG.md) of every step: what I built, the
decisions I took and why, what surprised me, and which parts I wrote myself and
which parts an AI assistant wrote. The working rules, plan and measurements
are in [harness/](harness/README.md).

## Status

| Part                                        | State        |
|---------------------------------------------|--------------|
| PostgreSQL with pgvector in Docker          | Done         |
| Schema with full-text and vector indexes    | Done         |
| Embedding service (Python, FastAPI)         | Done         |
| Loader: arXiv → embeddings → PostgreSQL     | Done         |
| Search queries written and checked by hand  | Done         |
| API with `/search/keyword` and `/search/vector` (Fastify) | Done    |
| Evaluation on SciFact (nDCG@10, bootstrap intervals)      | Done    |
| Hybrid search `/search` with optional reranking           | Done         |
| Loading papers through a queue (SQS)                      | Done, on AWS Emulator |
| Adding a paper by arXiv link, `POST /papers`              | Done, on AWS Emulator |
| Chat with sources, `POST /chat` and a page in SvelteKit   | Done, on a laptop only |
| AWS infrastructure for two regions ([infra/](infra/README.md)) | Deployed to AWS Emulator with stand-in servers |

## How it works

```
                 ┌────────────┐
   arXiv API ───▶│   Loader   │──── texts ───▶ ┌──────────────┐
                 │ (Node, TS) │◀── vectors ─── │  ML service  │
                 └─────┬──────┘                │ (Python)     │
                       │ documents + chunks    └──────────────┘
                       ▼
                 ┌────────────────────────┐
                 │ PostgreSQL + pgvector  │
                 │  tsvector  → GIN index │
                 │  vector    → HNSW index│
                 └────────────────────────┘
```

1. The loader gets about 300 recent papers from arXiv (categories `cs.IR` and `cs.CL`).
2. It sends the text of each paper to the ML service, in batches of 32, and gets one vector per paper.
3. It saves each paper as a document and a chunk, in one transaction per batch.
4. PostgreSQL keeps two views of the same text: the words (for keyword search) and the vector (for search by meaning).

## Stack

- **Database:** PostgreSQL 17 with pgvector, in Docker
- **Loader and API:** Node.js, TypeScript, `pg`, `tsx`
- **ML service:** Python 3.12, FastAPI, sentence-transformers, embedding model `harrier-oss-v1-0.6b` on a Mac or `bge-small-en-v1.5` in Docker ([how to choose](ml/README.md#choose-a-model))

## Run it with Docker

Requirements: Docker only.

```bash
cp .env.example .env                 # then set POSTGRES_PASSWORD
docker compose up -d --build         # database, ML service and API
docker compose run --rm loader       # loads about 300 papers
curl -s 'localhost:3000/search/vector?q=how%20to%20evaluate%20search%20quality'
```

The first build takes a few minutes, and the first start downloads the model
(about 130 MB). A new database applies `migrations/` by itself.

## Run it for development

Requirements: Docker, Node.js 22 or newer, Python 3.12. Here only the database
runs in Docker, so do not start the `ml` and `api` containers at the same time:
they use the same ports.

**1. Database**

```bash
cp .env.example .env        # then set POSTGRES_PASSWORD
docker compose up -d db
docker compose exec -T db psql -U app -d hps -v ON_ERROR_STOP=1 < migrations/001_init.sql
docker compose exec -T db psql -U app -d hps -v ON_ERROR_STOP=1 < migrations/002_submissions.sql
docker compose exec -T db psql -U app -d hps -v ON_ERROR_STOP=1 < migrations/003_metadata.sql
docker compose exec -T db psql -U app -d hps -v ON_ERROR_STOP=1 < migrations/004_embedding_model.sql
docker compose exec -T db psql -U app -d hps -v ON_ERROR_STOP=1 < migrations/005_chunk_vectors.sql
docker compose exec -T db psql -U app -d hps -v ON_ERROR_STOP=1 < migrations/006_license.sql
docker compose exec -T db psql -U app -d hps -v ON_ERROR_STOP=1 < migrations/007_full_text.sql
docker compose exec -T db psql -U app -d hps -v ON_ERROR_STOP=1 < migrations/008_passages.sql
```

Set the password before the first start. PostgreSQL only reads it when the data
volume is created.

**2. ML service** (in a second terminal)

```bash
cd ml
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --port 8001
```

The first start downloads the model (about 130 MB). More details in [ml/README.md](ml/README.md).

**3. Load the papers**

```bash
npm install
npm run load
```

The last line says how many papers are new. The script can be run again at any
time: papers that are already loaded are skipped.

**4. Check the data**

```bash
docker compose exec db psql -U app -d hps -c "SELECT count(*) FROM documents;"
```

**5. Start the API**

```bash
npm run dev
curl -s 'localhost:3000/search?q=how%20to%20evaluate%20search%20quality'
curl -s 'localhost:3000/search?q=how%20to%20evaluate%20search%20quality&rerank=true'
curl -s 'localhost:3000/search/keyword?q=retrieval%20augmented%20generation'
curl -s 'localhost:3000/search/vector?q=how%20to%20evaluate%20search%20quality'
```

All routes take `q` (required) and `limit` (1 to 50, default 10), and return
`{ "results": [{ "arxivId", "title", "score" }] }`.

| Route | How it searches | When the ML service is down |
|---|---|---|
| `/search` | BM25 and vectors, merged | BM25 only, with `"strategy": "bm25"` |
| `/search/keyword` | PostgreSQL full-text search | Keeps working |
| `/search/vector` | Vectors | 503 |

`/search` also takes filters: `category=cs.IR`, `author=vaswani`, `yearFrom=2017` and `yearTo=2020`. A query that is an
author's name or an arXiv id puts those papers first. Its results also have `authors`, `publishedDate` and `categories`.
If your database is older than these fields, run `npm run backfill` once.

`npm run licenses` looks up the license of each stored paper that has none yet. Then
`npm run fulltext` stores the full text of the papers under CC BY or CC BY-SA, by section and with the captions of figures
and tables. Last, `npm run embed` cuts it into passages and makes their vectors, about 8 per second on an M3 Pro. Run all
three again after adding papers.

`/search` then also looks in the full text. When a passage fits the query better than the abstract, the result has a
`passage`: its section, its text, a link to that place on arXiv, and the license.

Filters: `category`, `yearFrom`, `yearTo`, and `author` (words of one name) or `authorName` (exactly that name). These say
what there is to choose from, while somebody types:

```bash
curl -s 'localhost:3000/suggest/authors?q=li'            # name and number of papers
curl -s 'localhost:3000/suggest/categories?q=retrieval'  # also by code: q=cs.IR
```

arXiv gives names and not identities, so two people with the same name are one author here. With a filter `q` can be left
out: the answer is then the newest papers first, with the strategy `newest`.

`/search` also takes `rerank=true`, and its answer has `strategy` and `reranked`. The
first reranked search downloads and loads a 1.1 GB model. If that takes too long, the
results keep their first order and `reranked` is `false`.

**Add a paper** (needs the queues, see [infra/README.md](infra/README.md))

```bash
curl -s localhost:3000/papers -H 'content-type: application/json' -d '{"source": "https://arxiv.org/abs/1706.03762"}'
curl -s 'localhost:3000/papers/status?source=1706.03762'    # queued, ready or not_found
```

**Use the page**, and ask questions (asking needs [Ollama](https://ollama.com), which runs the chat model on your computer)

```bash
ollama serve                    # in its own terminal
ollama pull qwen3.5:4b          # once, 4 GB
npm --prefix web install        # once
npm --prefix web run dev        # then open http://localhost:5173
                                # MATH_RENDERER=katex in front draws formulas with KaTeX instead of Temml
```

In the search field, `@` or `author:` suggests authors, `topic:` topics, and `year:` takes `2025` or `2024-2026`. A chosen one
becomes a tag that narrows the search and stays in the page address. A click on an author or topic in a result does the same.
Ask has the same tags: the answer then uses only papers that they allow.

The page shows what the API measures: `/search` and `/chat` send the time of each stage in the standard `Server-Timing`
header, and `/health/parts` says which parts work. ⌘K or Ctrl K lists all commands and their keys.

`POST /chat` with `{"question": "..."}` finds the 4 nearest passages and the abstracts of the 3 best papers, then streams the
events `sources`, `text` and `done`. The answer uses only those texts, and each number in it, like `[2]`, is one of them: an
abstract or, for example, Section 4.2. If they do not contain it, the status is `no_answer`. Without a chat model the
papers still come back, with `search_only`. The body takes the same filters as `/search`, such as `"authorName": "Wei Chen"`. A small model can misread a paper, so check the source.

To see which parts are at work, run `npm run monitor` and open http://localhost:3100. It is a separate program for this
machine only, and asks nothing while its page is closed.

**6. Tests and evaluation**

```bash
npm test
scripts/fetch-data.sh   # SciFact and NFCorpus, into data/
npm run eval            # the first run needs the ML service
npm run eval:fulltext   # search with and without the full text. Needs the database and the ML service
npm run eval:chat       # the chat answers. Needs the database, the ML service and Ollama
```

## Project structure

```
docker-compose.yml       database, ML service, API and loader
Dockerfile               image for the API and the loader
migrations/              SQL schema
queries/                 search queries written by hand
scripts/                 downloads the evaluation data
tests/                   tests with a fake database and a fake ML service
harness/                 rules, plan and measurements
src/                     loader and API
  load.ts                loader entry script
  server.ts              API entry point
  publish.ts, worker.ts  loading through a queue: arXiv -> SQS -> database
  lookup.ts              checks with arXiv the papers that users add
  ingest/                the queue and the worker's rules for failures
  app.ts                 builds the Fastify app (no side effects, so it can be tested)
  plugins/               the database pool as a Fastify plugin
  routes/                the search routes and their JSON schemas
  chat/                  the question, the papers and the answer with its sources
  search/                BM25, fusion, query signals, router, hybrid search
  eval/                  the evaluation: dataset, metrics, router training
  constants/             configuration values, shared objects, SQL statements
  helpers/               small pure functions
  services/              one folder per external system
    papers/              arXiv
    embedding/           the ML service
    reranker/            the ML service's reranker
    paperIndex/          the in-memory BM25 index of all papers
    chat/                the chat model (Ollama)
    database/            the PostgreSQL pool
  types/
web/                     the page: search, ask, add a paper, status (SvelteKit)
ml/                      embedding service (Python, FastAPI), with its own Dockerfile
```

## Design decisions

**Two tables: `documents` and `chunks`.** Today one abstract is one chunk. The
tables are separated because a full PDF will later be split into many chunks,
and the schema does not need to change for that.

**The `tsvector` is a generated, stored column.** `to_tsvector` is expensive.
Generating it once per insert saves resources, instead of computing it for every
row in every search. A stored column can also have an index.

**GIN index for keyword search.** A B-tree index cannot find a word buried inside
a paragraph. GIN is an inverted index: it maps each word to the rows that contain it.

**HNSW index with cosine distance for vector search.** HNSW can be created on an
empty table and handles new rows as they arrive. Cosine distance compares the
angle between two vectors and ignores their length, which is how this model is
meant to be used.

**The query prefix is added in the ML service.** The model expects a fixed
sentence in front of search queries. The service adds it, so every client gets
the same behaviour and none of them needs to know the model's rule.

**One transaction per batch in the loader.** A paper is two rows. Both are saved
or neither is, so there is never a document that no search can find.

**The loader can be run again safely.** `ON CONFLICT (arxiv_id) DO NOTHING`
skips papers that are already loaded, so after a crash the script continues
where it stopped.

**Embeddings are requested before the transaction starts.** The HTTP call is
slow, and an open transaction should not hold a database connection while it waits.

## Results

nDCG@10 on 807 training queries of [SciFact](https://github.com/allenai/scifact), 5-fold cross-validation.
The interval compares each method with the best fixed one.

| Method | nDCG@10 | Difference, 95% interval |
|---|---|---|
| BM25 | 0.695 | -0.072 [-0.087, -0.057] |
| Vector search | 0.747 | -0.020 [-0.032, -0.008] |
| Reciprocal Rank Fusion | 0.751 | -0.016 [-0.024, -0.007] |
| **Weighted fusion** (used by `/search`) | **0.767** | best fixed method |
| Router, word rarity only | 0.768 | +0.001 [-0.004, +0.006] |
| Router, all signals | 0.766 | -0.000 [-0.006, +0.005] |
| Oracle: the best method for each query | 0.817 | +0.050 [+0.042, +0.059] |

**The router did not work, and that is a result.** The idea was to read cheap signals from a query (rare
words, digits, acronyms, negation) and pick the best search method for it. The oracle shows that a perfect
choice would gain 0.05, but these signals do not predict it. The API uses weighted fusion for every query.

**The reranker did not help either.** On 300 of these queries it changed nDCG@10 from 0.753 to 0.735, a difference
of -0.018 [-0.040, +0.006]. Reranking 20 papers took about 0.65 s per query on a laptop GPU and 2.1 s on its CPU. That is
why `/search` does not rerank unless asked.

**Limits.** One dataset of scientific claims, where most queries have one relevant paper. Words such as "why"
or "versus" appear in few of its queries, so those signals were hardly tested. The fusion weight was tuned
there, not on arXiv questions. The final run on the held-out test queries is still to do.
