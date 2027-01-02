# Facts

Measured or checked data. Each row names its source.

| Fact | Value | Source |
|---|---|---|
| Papers loaded | About 300, from `cs.IR` and `cs.CL` | Log, step 4 |
| Vector query, sequential scan + sort | About 2.8 ms (estimated cost 333) | Log, step 5 |
| Vector query, HNSW index scan | About 0.96 ms (estimated cost 98) | Log, step 5 |
| Index choice at 300 rows | PostgreSQL prefers the sequential scan | Log, step 5 |
| Embedding model download | About 130 MB | README |
| Keyword scoring | `ts_rank`, which is not BM25: it uses no IDF | `src/constants/queries/index.ts` |

## Query datasets (BEIR copies), checked 2026-12-29

Counted with regular expressions, so the cue rates are estimates. "Missing term"
means a query word that appears in no document, without stemming.

| | SciFact train | SciFact test | NFCorpus train | NFCorpus test |
|---|---|---|---|---|
| Documents in corpus | 5,183 | 5,183 | 3,633 | 3,633 |
| Queries | 809 | 300 | 2,590 | 323 |
| Relevant documents per query | 1.14 | 1.13 | 42.69 | 38.19 |
| Queries with exactly one relevant document | 90% | 92% | 7% | 7% |
| Median query words | 12 | 12 | 2 | 2 |
| Comparison / negation cues | 8% / 9% | 11% / 10% | 3% / 1% | 4% / 1% |
| Cause / time cues | 7% / 7% | 8% / 8% | 1% / 1% | 1% / 1% |
| Definition cues | 0% | 0% | 1% | 0% |
| Digits / hyphens / acronyms | 42% / 33% / 39% | 38% / 36% / 38% | 1% / 4% / 4% | 2% / 4% / 4% |
| Any missing term | 22% | 23% | 16% | 17% |

Identical query text in train and test: 2 in SciFact, 3 in NFCorpus.

## Baseline check on SciFact test, 2026-12-29

Scored once, only to confirm that the pipeline reproduces published results. Do not use for
router decisions. Computed by a separate script from the saved rankings, not by the project's own metrics.

| Method | Our nDCG@10 | Published | Source of the published value |
|---|---|---|---|
| BM25 (Tantivy, since removed) | 0.684 | 0.679 | [Pyserini, BM25 flat](https://castorini.github.io/pyserini/2cr/beir.html) |
| Dense, bge-small-en-v1.5 | 0.713 | 0.713 | [Model card](https://huggingface.co/BAAI/bge-small-en-v1.5) (self-reported) |

## Comparison on SciFact train, 2026-12-30

Source: `npm run eval`. 807 queries, 5-fold cross-validation, nDCG@10. `ndcg` equals `pytrec_eval` on all 807
BM25 rankings (largest difference 0).

| Method | nDCG@10 | Minus best fixed, 95% interval |
|---|---|---|
| BM25 | 0.695 | -0.072 [-0.087, -0.057] |
| Dense | 0.747 | -0.020 [-0.032, -0.008] |
| RRF | 0.751 | -0.016 [-0.024, -0.007] |
| Weighted fusion (the best fixed method) | 0.767 | |
| Router, IDF only | 0.768 | +0.001 [-0.004, +0.006] |
| Router, all signals | 0.766 | -0.000 [-0.006, +0.005] |
| Oracle over BM25, dense and weighted fusion | 0.817 | +0.050 [+0.042, +0.059] |

- The strategies differ on 337 of 807 queries. Oracle noise floor: 0.005.
- Best dense weight: 0.6 (0.769 when chosen and scored on the same queries).
- A first router, trained to predict the winning method, scored 0.749 to 0.751, worse than fixed fusion.
  Predicting each method's nDCG fixed that.
- The TypeScript BM25 scores 0.695; Tantivy scored 0.696 on the same queries.

## Reranker, 2026-12-30

`BAAI/bge-reranker-base` over the top 20 of weighted fusion, on 300 SciFact train queries spread evenly.
Measured with a separate script, not with `npm run eval`.

| | nDCG@10 |
|---|---|
| Weighted fusion | 0.753 |
| Then reranked | 0.735 |
| Difference | -0.018 [-0.040, +0.006], better on 36 queries, worse on 62 |

| Time per query, 20 papers | p50 | p95 |
|---|---|---|
| Apple GPU, 300 queries | 0.65 s | 0.73 s |
| CPU, 10 queries (few, so only a rough value) | 2.06 s | 2.36 s |

## Where the time goes, 2026-12-30

One query at a time, on an Apple laptop, measured with separate scripts. Search stages use SciFact texts.

| Stage | 300 documents, p50 | 5,183 documents, p50 |
|---|---|---|
| Embed the query (ML service, GPU) | 10 ms | 10 ms |
| BM25 in memory | 0.03 ms | 0.6 ms |
| Exact vector search in JavaScript | 0.1 ms | 2.2 ms |
| Weighted fusion | 0.02 ms | 0.02 ms |
| Build the BM25 index | 27 ms, once | 411 ms, once |

Embedding a query on the CPU, without the HTTP call: 11 ms (20 queries). PostgreSQL is not measured yet: the
database was empty.

## Reranker alternatives, 2026-12-30

Top 20 of weighted fusion, the same 300 SciFact train queries. "Blended" mixes the reranker with the fusion
rank, with the weight chosen by cross-validation. Fusion alone scores 0.753.

| Model | GPU p50 | CPU p50 | Reranked: change | Blended: change |
|---|---|---|---|---|
| `BAAI/bge-reranker-base` (current) | 650 ms | 2,060 ms | -0.018 [-0.040, +0.006] | +0.008 [-0.005, +0.021] |
| `cross-encoder/ettin-reranker-68m-v1` | 471 ms | not measured | -0.001 [-0.022, +0.021] | +0.012 [-0.004, +0.028] |
| `cross-encoder/ettin-reranker-32m-v1` | 170 ms | 755 ms | -0.012 [-0.033, +0.010] | +0.013 [+0.002, +0.025] |
| `cross-encoder/ettin-reranker-17m-v1` | 73 ms | 233 ms | -0.025 [-0.046, -0.004] | +0.004 [-0.008, +0.016] |
| `cross-encoder/ms-marco-MiniLM-L6-v2` | 109 ms | not measured | -0.035 [-0.057, -0.013] | -0.004 [-0.011, +0.003] |
| `cross-encoder/ms-marco-TinyBERT-L2-v2` | 14 ms | not measured | -0.058 [-0.081, -0.034] | +0.001 [+0.000, +0.002] |

- **Not confirmed:** the best one, Ettin 32m blended, was tested again on the other 507 train queries with the
  weight fixed at 0.6. The gain fell to +0.005 [-0.005, +0.015].
- Cutting the text to 256 tokens halved the time of MiniLM (52 ms) and made it worse (-0.057).
- `mixedbread-ai/mxbai-rerank-xsmall-v1` was stopped because it was much slower than the others. No result.


## Platform, 2026-12-30

| Fact | Value | Source |
|---|---|---|
| Papers on arXiv | 3,324,727 | [arXiv](https://arxiv.org/stats/monthly_submissions), 2026-12-29 |
| Database that accepts connections and never answers | `/health/ready`: 503 in 2.0 s. `/search/vector`: 500 in 3.6 s, of which 0.6 s is the first embedding. | Both real services, fake socket as the database |
| Search text in the logs of that run | 0 lines | Same run |

AWS uptime figures and the emulator comparison are in [plans/platform.md](plans/platform.md).

Hung ML service, `/search/vector`, five requests in a row: 5.0, 5.0, 5.0, 0.03 and 0.02 s (all 503).
Hung database, `/search/keyword`: 503 in 3.0 s. ML service started from a folder without internet: same
vector as the downloaded model (difference 0.0), 0 contacts to huggingface.co instead of 4.

### ML image (built from `ml/Dockerfile`, CPU, no network)

| Fact | Value |
|---|---|
| Ready after | about 3 s |
| Image size, memory in use | 2.23 GB, 833 MB |
| One query, 100 in a row | first 25 ms, median 12.7 ms, slowest 45 ms |
| 5,183 abstracts and 807 queries | 228 s |
| Cosine similarity with the recorded vectors | at least 1.000000 (rounded) for all 5,990 |
| SciFact train, nDCG@10 | Every method equal to the recorded score: BM25 0.695, dense 0.747, weighted fusion 0.767 |

## Search on our own papers

300 arXiv papers (cs.IR, cs.CL), local API and PostgreSQL, ML service on an Apple GPU, 200 requests one after
another over 10 queries, 2026-12-30. Speed only: there are no relevance labels for these papers.

| Route | p50 | p99 |
|---|---|---|
| `/search` | 23.8 ms | 132.8 ms |
| `/search/vector` | 18.2 ms | 27.5 ms |
| `/search/keyword` | 1.6 ms | 3.0 ms |

## Author names in the ranking

305 stored papers, one query of each kind per paper, 2026-12-30. Share of queries with a right paper in first
place (MRR@10 in brackets). The queries are generated from the papers, so real users will do worse.

| Query | Before | Names in BM25 | Names in BM25 and named papers first (used) |
|---|---|---|---|
| First author, full name | 1% (0.023) | 11% (0.360) | **100% (1.000)** |
| First author, surname | 2% (0.080) | 17% (0.409) | **95% (0.964)** |
| Surname and 2 title words | 64% (0.729) | 72% (0.805) | **72% (0.805)** |
| 3 title words (must not get worse) | 88% (0.920) | 88% (0.920) | 88% (0.920) |

The SciFact evaluation has no authors, so its results do not change.

## Filters

`/search`, 160 requests each: no filter p50 21.4 ms, category 22.2 ms, category and years 25.1 ms.

Vector search with a filter that keeps 1% of 20,000 generated rows, 30 queries, pgvector 1.0.0: it found 0 of 10
with `hnsw.iterative_scan` off, and 10 of 10 with `strict_order`. The 305 real papers are too few to show this.

## A flood of requests to the ML service

2026-12-30, on a laptop, with the service held to one CPU core and one thread, 8 s each. One user sends 5 searches per
second with a time limit of 1 s, while others send as many requests as they can. One run of each.

| Flood | User's searches embedded, before | With the queue | Breaker would open, before / after |
|---|---|---|---|
| None | 35 of 35, p50 42 ms | 35 of 35, p50 40 ms | 0 / 0 |
| 20 connections, reranking | 0 of 35 | **35 of 35, p50 23 ms** | 11 / 0 |
| 150 connections, searches | 0 of 35 | 4 of 35, the other 31 told "busy" | 11 / 0 |

After "busy" the API answers with keyword results without waiting. The queue cannot tell the user from the flood when
both send searches. That is what the limit per address is for.

## Embedding models on a MacBook (M3 Pro, 36 GB), 2026-12-30

300 SciFact train queries against 2,000 abstracts: every relevant one and random others. That is easier than the full
set, so compare the rows with each other only. nDCG@10, 16-bit weights on the GPU except bge. BM25 alone: 0.754.

| Model | Numbers per vector | Dense | Hybrid (weight 0.6) | Hybrid minus bge, 95% interval | Query, median | Abstracts per second | GPU memory |
|---|---|---|---|---|---|---|---|
| bge-small-en-v1.5 (current) | 384 | 0.810 | 0.821 | | 6 ms | 136 | 1.1 GB |
| **harrier-oss-v1-0.6b** | 1,024 | **0.855** | **0.847** | +0.025 [+0.007, +0.045] | 31 ms | 6.9 | 3.5 GB |
| Qwen3-Embedding-0.6B | 1,024 | 0.797 | 0.818 | -0.003 [-0.022, +0.016] | 31 ms | 6.9 | 3.5 GB |
| Qwen3-Embedding-4B | 2,560 | 0.846 | 0.845 | +0.024 [+0.003, +0.046] | 128 ms | 1.2 | 9.4 GB |
| Qwen3-Embedding-4B, cut | 384 | 0.795 | 0.833 | +0.011 [-0.010, +0.033] | 128 ms | 1.2 | 9.4 GB |

The general web-search instruction was used for Harrier and Qwen3. Long texts were not tested.

Our own 305 papers with Harrier: vectors made in about 5 s, `/search` p50 49 ms and p99 68 ms (bge-small: 16 and 29 ms).
One long text, on the GPU: 1,000 tokens 0.4 s, 4,000 1.9 s, 8,000 4.7 s, 16,000 13.2 s. The model stops at 32,768.

### The full SciFact train split with Harrier, 807 queries and 5,183 abstracts

`npm run eval`, nDCG@10, about 24 min for the first run. In brackets: bge-small, from the comparison above.

| BM25 | Dense | Weighted fusion, 0.6 | 0.7 | 0.8 | 0.9 |
|---|---|---|---|---|---|
| 0.695 (0.695) | 0.798 (0.747) | 0.789 (0.769) | 0.796 | 0.799 | 0.800 |

Our 305 papers, one generated query of each kind per paper, right paper first:

| Query | Weight 0.6 | 0.7 | 0.8 | 0.9 | Only dense |
|---|---|---|---|---|---|
| Surname and 2 title words | **91%** | 88% | 83% | 79% | 76% |
| 3 title words | **96%** | 95% | 94% | 94% | 92% |

SciFact queries are whole sentences, so they need keywords less than these. With bge-small and 0.6 the same two
kinds gave 72% and 88%, measured before with an earlier script.

## Chat answers from three local models (M3 Pro, 36 GB), 2026-12-30

`npm run eval:chat`: 34 questions about our 305 papers, written by the agent from the abstracts. 22 have their answer in
an abstract. Of the 12 others, 7 ask for a detail that the paper's abstract does not give, and 5 are about something else.

| | qwen3.5:4b | gemma4:e2b | gemma3:4b |
|---|---|---|---|
| Search found the right paper | 22 of 22 | 22 of 22 | 22 of 22 |
| Right paper cited, with every expected fact | **22 of 22** | 19 of 22 | 18 of 22 |
| Said that the papers do not have the answer | **12 of 12** | 10 of 12 | 7 of 12 |
| Answers with a number that is not in a cited paper | 0 | 0 | 4 |
| First word, whole answer (mean) | 1.9 s, 3.4 s | 2.2 s, 2.8 s | 3.6 s, 4.8 s |

**These scores are too kind.** They check names and numbers, not meaning. Reading the 22 Qwen answers showed at least 2
that cite the right paper and misstate it: one says the note is newer when the paper says the lookup is, one says
checking "falls further to 51%" from 27%. The questions also use words from the abstracts, so real ones are harder.
Times vary: a first Qwen run, during a download, took 3.3 s and 4.9 s.

## Licenses of the stored papers, 2026-12-31

Source: `npm run licenses`, then a count in the database.

| License | Papers | Full text |
|---|---|---|
| CC BY 4.0 | 148 | Yes |
| CC BY-SA 4.0 | 3 | Yes |
| arXiv's default license | 142 | No |
| CC BY-NC-SA 4.0 | 7 | No |
| CC BY-NC-ND 4.0 | 4 | No |
| None listed | 1 | No |

- 305 papers took 42 s: 300 recent ones from arXiv's list, 5 one by one.
- Attention Is All You Need, BERT, DPR and RAG use arXiv's default license, so they keep only their abstract.
- 12 of the 151 open papers, picked at random, all have a web version on arXiv with sections, figures and captions.

## Full text of the open papers, 2026-12-31

Source: `npm run fulltext`, then counts in the database.

- 145 of the 151 open papers are stored: 4,059 sections and 3,065 captions, about 8 million characters of sections, 8 MB on disk. The other 6 have no web version on arXiv.
- The reader lost 1,343 of 717,335 words (0.2%), compared with all the text of the same pages outside references, tables, formulas and figures.
- Half of the sections are shorter than 1,381 characters, 9 of 10 shorter than 4,160. The longest has 67,498, so search must cut them.

## Search in the full text, 2026-12-31

Source: `npm run eval:fulltext`, on our 305 papers. 145 of them have full text: 13,180 passages, 175 MB of vectors with their index.

| Questions | Abstracts only: first / top 5 | With passages: first / top 5 | Change in MRR@10 (95%) |
|---|---|---|---|
| 27 about details in the text, to choose the method | 19 / 24 | 25 / 27 | +0.191 (0.074 to 0.327) |
| 27 about details in the text, held out | 23 / 25 | 25 / 27 | +0.068 (0.012 to 0.136) |
| 22 older questions, from abstracts | 22 / 22 | 22 / 22 | 0 |
| 145 last sentences of abstracts, papers with full text | 133 / 142 | 138 / 143 | +0.021 (0.003 to 0.041) |
| 160 last sentences of abstracts, papers without | 146 / 154 | 146 / 152 | -0.003 (-0.013 to 0.007) |

- The agent wrote the questions from the passages, and only about papers with full text. Real questions are vaguer, so expect less.
- Through the API on the held-out 27: first for 25, median 60 ms for the whole request. With reranking first for 26, 0.7 s each.
- All 114 links to a section in those results point to a place that exists on the page.

## Suggestions for authors, 2026-12-31

Our own 305 papers have 1,315 author names, 112 of them on 2 or more papers, and an M3 Pro answered one request at a time.

- Time of 600 suggestions, for 1 to 8 typed letters: median 0.9 ms, 95% within 1.2 ms, slowest 4.6 ms. The goal was 100 ms.
- 170 names checked: the number of papers next to the name was always the number that `authorName` finds, all by that name.
- 7 names have letters such as ł, ø or æ. They are found only when typed with that letter.

## What the monitor costs, 2026-12-31

480 searches one after another on an M3 Pro, in 16 blocks with the monitor's page open or closed in turns.

| | Closed | Open |
|---|---|---|
| Median search | 55.0 ms | 54.6 ms |
| 95% of searches are faster than | 65.0 ms | 65.0 ms |

- Difference of the medians: between -1.4 and 0.6 ms (95% interval), so none was found.
- The monitor used 0.3% of one CPU core. What it costs the database and Docker is not in that number.
- The counters in the API are always on: 11.4 instead of 10.0 microseconds for an empty request.

## Chat answers from the full text, 2026-12-31

Source: `npm run eval:chat` with `qwen3.5:4b`, 58 questions. New: 24 about facts that are only in a section or a caption,
written by the agent from the passages. 2 older questions "without an answer" have one in the full text, so they were replaced.

| | 5 abstracts (before) | Nearest text of each of 5 papers | Those and all 5 abstracts | 4 passages and 3 abstracts (now) |
|---|---|---|---|---|
| Fact in an abstract: right paper and every fact | 22 of 22 | 19 | 21 | **22** |
| Fact only in the full text: right paper and every fact | 1 of 24 | 17 | 15 | **23** |
| Said that the papers do not have the answer | 12 of 12 | 11 | 12 | **12** |

- The last way was chosen on these same questions, so expect a little less on new ones.
- In all 23, the cited text itself contains the facts.
- 4 answers had a number that is not in the cited text. Read by the agent: 3 are right conversions (0.33 as 33%), and 1 is in
  the abstract of the same paper, so the number is right and the citation wrong. None was invented.
- Still misstated: one answer says that samples are rejected after they pass the checks, but failing them is the reason.
- Reading takes 18% longer than 5 abstracts (median of 10 questions, 2,154 instead of 1,761 tokens).

## The page, 2026-12-31

Source: the built page in headless Chrome on the M3 Pro, with the API on the same machine.

- All scripts together: 50 kB compressed. The one font file for Latin text: 36 kB.
- axe-core found no violations on the 4 pages and the command list, light and dark. Not tried with a real screen reader.
- A search took 55 to 145 ms, most of it for the embedding.

## Formulas, 2027-01-01

Source: the newest 600 abstracts of cs.IR, cs.CL and cs.LG from the arXiv API, and both builds of the page in headless Chrome.

- 125 of 600 abstracts and 5 of 600 titles have formulas: 602 in all. Temml 0.14.1 and KaTeX 0.19.7 each fail on 1, the same one: a
  command that its authors made up (`\dLPD`).
- Compressed, loaded only when a result has a formula: 59 kB of script for Temml, 76 kB for KaTeX and its fonts on top.
- Not measured: formulas in the sections of our own papers. Not tried with a real screen reader.

## Which sentence is the evidence, 2027-01-02

Source: a one-time script, not in the repo. 200 of the 564 claim and abstract pairs of SciFact train, where people marked the sentences
that support or contradict the claim. "Right" means that the chosen sentence is one of them. The time is for 80 sentences on the GPU of the
M3 Pro, about one page of 10 results (median of 7).

| Chosen by | Right | Against words (95%) | One page |
|---|---|---|---|
| Chance | 0.226 | | |
| Words in common, rare ones count more | 0.560 | | under 1 ms |
| `BAAI/bge-reranker-base` | 0.570 | +0.010 [-0.070, +0.085] | 441 ms |
| `bge-small` | 0.600 | +0.040 [-0.030, +0.110] | 128 ms |
| `cross-encoder/ettin-reranker-17m-v1` | 0.645 | +0.085 [+0.020, +0.150] | 51 ms |
| `cross-encoder/ettin-reranker-32m-v1` | 0.665 | +0.105 [+0.035, +0.175] | 112 ms |
| `harrier` | 0.675 | +0.115 [+0.045, +0.180] | 2,584 ms |

- Adding the words to the score of an embedding model did not help: 0.575 with `bge-small`, 0.625 with `harrier`.
- These are claims about medical abstracts. Our own questions and sections are not measured yet.
- No GPU: `ettin-reranker-17m-v1` took 123 ms for the same 80 sentences on the processor of the M3 Pro. Not measured in Docker.
- A lowest score of about 6 tells related from unrelated. At 5.73, 99% of the matching abstracts keep their mark with every right sentence,
  and 21% of the abstracts of another claim still get one. At 6.84: 94%, 97% of the right ones, and 6%. Chosen and measured on the same
  200 claims, so expect a little less.

### On our own papers, 2027-01-02

Source: a one-time script with the real search, `harrier` and the 54 questions of `src/eval/fullTextQuestions.ts`. Best score in each passage:

| Passages of | Number | At least 6 | At least 7 | At least 8 |
|---|---|---|---|---|
| The paper the question was written about | 49 | 49 | 48 | **48** |
| Other papers in the results | 167 | 105 | 54 | **17** |
| 10 short searches, such as "agent memory" | 23 | 22 | 19 | **10** |

- The lowest score is now 8. On the SciFact claims that keeps 91.5% of the right sentences, and 1% of the unrelated abstracts get a mark.
- Read by the agent, once: in 4 of the 49 another sentence of the passage answers better, and 2 more are doubtful. In the other papers
  the marks between 6 and 8 were mostly useless.
- Short searches stay weak: some marks above 8 say little, such as "We declare that all the generated content of LLMs has been reviewed".
- Time in the API for the sentences of one search: median 23 ms, at most 242 ms, for a median of 18 sentences. Few results have a passage.
- The agent wrote these questions from the passages, so expect less with real searches.
