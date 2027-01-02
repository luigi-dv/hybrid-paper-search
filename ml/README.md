# ML service — hps (Hybrid Paper Search)

A small FastAPI service that turns text into embeddings. The Node API and the
loader call it; it has no database and keeps no state besides the model in memory.

- Models: `microsoft/harrier-oss-v1-0.6b` (1,024 dimensions) or `BAAI/bge-small-en-v1.5` (384)
- Output: normalised vectors (length 1), so cosine similarity equals the dot product

## Run it

Requires Python 3.12.

```bash
cd ml
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --port 8001
```

Run `uvicorn` from inside `ml/`: the imports start at `src`, which Python finds
relative to the current folder.

The first start downloads the model (about 130 MB) into the Hugging Face cache.
The service is ready when the log shows `Application startup complete`.

Interactive API docs: http://localhost:8001/docs

## Endpoints

| Method | Path            | Purpose                                              |
|--------|-----------------|------------------------------------------------------|
| POST   | `/embed`        | Embed a list of texts                                |
| POST   | `/rerank`       | Score how relevant texts are to a query              |
| POST   | `/sentences`    | Score how close sentences are to a query, fast       |
| GET    | `/health/live`  | The process is up                                    |
| GET    | `/health/ready` | The model is loaded; returns its name                |
| GET    | `/`             | Simple alive message                                 |

### POST /embed

Request:

```json
{ "texts": ["hybrid search with pgvector"], "is_query": false }
```

| Field      | Type     | Rules                                   |
|------------|----------|-----------------------------------------|
| `texts`    | string[] | required, 1 to 128 items                |
| `is_query` | boolean  | optional, default `false`               |

Response: one vector per text, in the same order.

```json
{ "model": "BAAI/bge-small-en-v1.5@5c38ec7c405e",
  "embeddings": [[-0.0338, -0.0217, "... 384 numbers"]] }
```

An invalid body (for example an empty `texts` list) returns `422`.

### When to set `is_query`

bge v1.5 expects a fixed sentence in front of search queries, and nothing in
front of the passages being searched. The service adds it, so clients only say
what the text is for:

- Storing a paper's text: `is_query: false` (the default)
- Embedding what a user typed in the search box: `is_query: true`

The same text gives a different vector in each mode.

### POST /rerank

Request: `{ "query": "...", "texts": ["...", "..."] }`, with 1 to 100 texts.
Response: `{ "scores": [0.01, 0.47] }`, one score per text in the same order. Higher is better.

The model (`BAAI/bge-reranker-base`, about 1.1 GB) is downloaded and loaded on the
first call, so that call is slow.

### POST /sentences

Request: `{ "query": "...", "sentences": ["...", "..."] }`, with 1 to 300 sentences.
Response: `{ "scores": [1.5, 9.4] }`, like `/rerank`, from a small and fast model (`cross-encoder/ettin-reranker-17m-v1`, 68 MB).
It is also downloaded and loaded on the first call.

### When it is busy

Model work waits in a queue: searches first, then reranking, then papers. One slot is always kept for searches.

- **429:** too many are waiting. The service works, so try again soon.
- **503:** no turn in time. The model is stuck or far too slow.

### Quick check

```bash
curl -s localhost:8001/embed -H 'content-type: application/json' \
  -d '{"texts":["hello"]}' \
  | python3 -c "import sys,json; print(len(json.load(sys.stdin)['embeddings'][0]))"
# 384
```

## Configuration

All settings are optional. To override one, copy `.env.example` to `.env`.

| Variable               | Default                  | Meaning                         |
|------------------------|--------------------------|---------------------------------|
| `LOG_LEVEL`            | `INFO`                   | Python logging level            |
| `EMBEDDING_MODEL`      | `harrier`                | `harrier` or `bge-small`, see below |
| `RERANKER_MODEL_NAME`  | `BAAI/bge-reranker-base` | Model loaded on the first `/rerank` call |
| `WORK_SLOTS`           | `2`                      | Requests the models work on at once, at least 2 |
| `MAX_WAITING_QUERIES`  | `16`                     | Searches that may wait before the answer is 429 |
| `MAX_WAITING_RERANKS`  | `2`                      | The same for reranking          |

### Choose a model

| `EMBEDDING_MODEL` | Dimensions | For |
|---|---|---|
| `harrier` | 1,024 | A Mac or another GPU. Better results, 3.5 GB of GPU memory |
| `bge-small` | 384 | Docker and small servers. Runs well on one CPU core |

After changing it, restart this service and run `npm run embed` in the main folder. That makes the missing vectors
and then switches search. Until it is done, search gives keyword results only. Vectors of the other model stay,
so switching back is quick.

## Structure

```
ml/
  main.py                      app factory; lifespan builds the container
  src/
    service_config.py          settings from environment / .env
    module/
      domain/ports/            EmbeddingModel: the interface the app depends on
      application/services/    EmbeddingService: the use case, adds the query prefix
                               WorkQueue: decides what the models work on first
      infrastructure/          SentenceTransformerModel (the real model), Container (wiring)
    routers/
      routes.py                mounts all routers
      dependencies.py          gives routes access to the container
      embed/                   POST /embed and its request/response schemas
      rerank/                  POST /rerank and its request/response schemas
      health/                  liveness and readiness
```

Dependencies point inwards: routers → application → domain. The infrastructure
layer implements the domain port, and only `container.py` names the concrete
model class. That is why the service can be tested with a fake model, without
PyTorch.
