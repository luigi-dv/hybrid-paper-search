# Plan: query router and hybrid search

Status: **revised 2026-12-29.** TypeScript replaces Rust, and the scope is smaller (decisions D21 to D24).

**Question.** Can cheap signals in a query choose between BM25, dense and hybrid retrieval better than the best
fixed method? A negative result is a valid result.

## Steps

| # | Step | Who | Done when | State |
|---|---|---|---|---|
| 1 | BM25, vector search, weighted fusion, signals, fit, bootstrap, evaluation command | Agent | Tests pass | Done |
| 2 | `ndcg`, `rrf`, `chooseStrategy` | Agent (D25) | Tests pass and `npm run eval` prints the table | Done |
| 3 | Check `ndcg` against `pytrec_eval` | Agent | Equal within 1e-6 | Done |
| 4 | Decide: does the router ship? | Author | Recorded in `docs/DESIGN.md` | Proposed: no (D26) |
| 5 | `POST /rerank` in the ML service | Agent | Tests pass; time per query measured | Done |
| 6 | `GET /search`: hybrid, optional `rerank=true`, BM25 fallback | Agent | Works on the loaded papers; the 503 path is tested | Tested with fakes, not on the real database |
| 7 | Review | Author | Reviewed | **Next** |
| 8 | Final run on SciFact test, once, with everything frozen | Agent | Table in `FACTS.md` | After 7 |
| 9 | README and learning log | Both | Every number has a source | README done except the final run |

## Rules

- Everything tuned is tuned on train, with 5-fold cross-validation. Test is used once, in step 8.
  One exception was approved: BM25 and dense were scored on test to compare with published results.
- The router must beat the **best fixed method** by at least 0.02 nDCG@10. Beating RRF is not enough.
- Paired bootstrap over queries, 10,000 resamples, 95% interval.

## Limits to state in the README

- One dataset of scientific claims, and most queries have one relevant paper.
- Intent words are rare in it (0 to 11% of queries), so those signals are hardly tested.
- Subword counts from the original design were dropped: they need the model's tokenizer.
