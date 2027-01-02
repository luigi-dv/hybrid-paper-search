# Design decisions

One entry per agreed decision. D1 to D16 were collected on 2026-12-29 from the
author's [learning log](LEARNING_LOG.md), the README and the migration.
"Not recorded" means the source names no alternative.

| # | Decision | Alternative considered | Why, and the trade-off | Source |
|---|---|---|---|---|
| D1 | Two tables, `documents` and `chunks` | Not recorded | A full PDF will later be many chunks, with no schema change. Today one abstract is one chunk. | README |
| D2 | Authors in a `TEXT[]` column | `authors` + `documents_authors` tables | arXiv only gives name strings, no ORCID | Log, step 2 |
| D3 | Generated, stored `tsvector` | Compute it in each query | Computed once per insert, and it can be indexed | Log, step 2 |
| D4 | GIN index for keyword search | B-tree | A B-tree cannot find a word buried inside a paragraph | Log, step 2 |
| D5 | HNSW index for vectors | Not recorded | Works on an empty table and handles new rows as they arrive | Log, step 2 |
| D6 | Cosine distance | Not recorded; reviewing distance metrics is an open question | Compares the angle and ignores the length | Log, step 2 |
| D7 | `BAAI/bge-small-en-v1.5`, `vector(384)` | Not recorded | A model with another size needs a migration and re-embedding | Log, step 2; `ml/README.md` |
| D8 | ML service in Python | Node | PyTorch, sentence-transformers and Hugging Face are Python first | Log, step 3 |
| D9 | Query prefix added in the service, with `is_query` | Each client adds it | Every client gets the same behaviour | Log, step 3 |
| D10 | The service depends on an `EmbeddingModel` port | Not recorded | Testable with a fake model, and models can be swapped | Log, step 3 |
| D11 | One transaction per batch of 32 | One request per paper; all 300 at once | A paper and its chunk are both saved or neither is. 32 balances requests and memory. | Log, step 4 |
| D12 | `ON CONFLICT DO NOTHING` in the loader | Not recorded | The loader can run again safely | Log, step 4 |
| D13 | Embed before `BEGIN` | Embed inside the transaction | A slow HTTP call must not hold a database connection | Log, step 4 |
| D14 | `websearch_to_tsquery` for user text | `to_tsquery` | Plain user text is a syntax error in `to_tsquery` | Log, step 5 |
| D15 | *The limit is replaced by D39.* ML service down or slow: 503 after 5 s | Not recorded | Keyword search keeps working | Log, step 6 |
| D16 | Both routes return the same shape, no snippet | Return a snippet | One response schema for both routes | Log, step 6 |

## Query router experiment

Chosen by the author on 2026-12-29. The reasons are the agent's summary; the
author should rewrite them in their own words.

| # | Decision | Alternative considered | Why, and the trade-off | Source |
|---|---|---|---|---|
| D17 | *Replaced by D24.* Evaluate on SciFact, then repeat on NFCorpus | SciFact only; both from phase 1 | Tests generalisation without doubling the early work | [Plan](../harness/plans/query-router.md) |
| D18 | *Replaced by D21.* BM25 from Tantivy, in Rust | Own BM25; a PostgreSQL extension | Also gives document frequencies, and leaves PostgreSQL unchanged. It is a second index to maintain. | Plan |
| D19 | *Replaced by D21.* Rust as a CLI first, HTTP only if the router wins | HTTP from the start; native Node module | No plumbing before the idea is proven | Plan |
| D20 | Minimum gain worth having: 0.02 nDCG@10 | 0.01; equal quality at lower cost | Smaller gains are hard to tell from noise with 300 test queries | Plan |
| D21 | TypeScript instead of Rust, with an in-memory BM25 index | Rust with Tantivy | One language and no extra service. The index lives in memory, so it suits thousands of papers, not millions. | Author, 2026-12-29 |
| D22 | *Replaced by D25.* The author writes nDCG, RRF and the router; the agent writes the rest | Author writes all core code; agent writes all | Finish sooner and still own the central ideas | Author, 2026-12-29 |
| D23 | Signals as plain named numbers | A 64-bit mask | Same information. In TypeScript the mask needs BigInt and gains nothing. | Author, 2026-12-29 |
| D24 | Cut pg-boss, NFCorpus and the reranker prediction | Keep them | Finish sooner. Results come from SciFact only and may not generalise. | Author, 2026-12-29 |
| D25 | The agent writes all code; the author reviews it | Split the core code (D22) | Fastest. Owning the code now depends on a real review. | Author, 2026-12-30 |

Chosen by the agent, waiting for the author's review:

| # | Decision | Alternative considered | Why, and the trade-off | Source |
|---|---|---|---|---|
| D26 | `GET /search` uses weighted fusion for every query. The router stays in the evaluation only. | Ship the router; RRF | The router ties with it, and it beats RRF by 0.016. The weight 0.6 was tuned on SciFact, not on our papers. | `harness/FACTS.md` |
| D27 | When the ML service fails, `/search` answers with BM25 only and says so in `strategy` | 503, as in `/search/vector` | A weaker answer is more useful than none, and the client can see it | `src/search/hybrid.ts` |
| D28 | The reranker is loaded on the first call | Load at startup, as the embedding model | It is 1.1 GB and optional. The first reranked search is slow and may time out. | `ml/` |
| D29 | The BM25 index is rebuilt when the number of chunks or the highest id changes | Rebuild on a timer or a restart | New papers appear at once. Edited text is not noticed, but the loader never edits. | `src/services/paperIndex` |
| D30 | Reranking is off unless the client asks for it | On by default; remove it | It did not improve quality on SciFact and adds 0.65 s or more | `harness/FACTS.md` |

## Platform

Chosen by the author on 2026-12-30. The reasons are the agent's summary; the author should rewrite them
in their own words.

| # | Decision | Alternative considered | Why, and the trade-off | Source |
|---|---|---|---|---|
| D31 | Abstracts only, for all of arXiv | Full text | Free to reuse and one vector per paper. Answers cannot use details from the full paper. | [Plan](../harness/plans/platform.md) |
| D32 | *Location set by D40.* Two regions, with Route 53 choosing the best one | One region first | Survives the loss of a region. Everything exists twice. | Plan |
| D33 | AWS Emulator, no AWS account | A real account; Floci, MiniStack, LocalStack | Free, and anyone can run the demo. It cannot prove uptime, speed or security. | Plan |
| D34 | No chunking model | A custom chunking model | An abstract is short enough to embed whole | Plan |
| D35 | Chat uses a small local model behind the Bedrock API | Real Bedrock with an account | Free and repeatable, and Bedrock can replace it later. The answers will be weaker. | Plan |
| D39 | Wait 1 s for a query vector, as a setting | 5 s | Shorter waits in an outage. A slow start of the ML service gives BM25 results sooner. | Plan |
| D40 | Regions in the European Union only | One in the US | Low latency for EU users, and their data stays there. Users elsewhere wait longer. | Plan |
| D41 | Keep only interesting conversations | All of them; none | Less personal data. Users get no full history. | [Conversations](../harness/plans/conversations.md) |
| D42 | A KMS key tied to the signed-in user | A key only the user holds | No history is lost with a key. An administrator could change the policy, so changes are recorded. | Conversations |
| D43 | Training uses opt-in, anonymous signals and topics, no text | Anonymized text | Free text is hard to make anonymous. There is less to learn from. | Conversations |
| D55 | Users add papers by arXiv link, checked with arXiv in a queue | Bulk import of 100,000 papers | The whole system can be seen working, and arXiv being slow or down does not matter. It does not show speed at scale. | [Plan](../harness/plans/platform.md) |
| D60 | Keep more metadata, and let users filter by it | Only title, authors and date | Free from arXiv. Papers stored before need a backfill. | Author, 2026-12-30 |
| D61 | No Kafka and no OCR. Figures with captions later, after chat | Both now | Few events, and arXiv papers already contain text. Abstracts have no images. | Agent's advice, accepted 2026-12-30 |

Chosen by the agent, waiting for the author's review:

| # | Decision | Alternative considered | Why, and the trade-off | Source |
|---|---|---|---|---|
| D36 | After 3 ML failures in a row, skip it for 10 s | A shorter timeout only; a library | Searches stay fast during an outage. After a recovery, up to 10 s of searches are still BM25 only. | `src/helpers/circuitBreaker.ts` |
| D37 | The embedding model is in the image; the reranker is not | Download at start; a shared volume | A start never depends on Hugging Face. The image grows by about 130 MB. | `ml/Dockerfile` |
| D38 | Clients never see details of a 5xx | Fastify's default, which shows the message | Internal names and addresses stay private. The request id leads to the log. | `src/plugins/errors.ts` |
| D44 | Ireland and Frankfurt first, the rest as a list | More regions from the start | Each region is a full copy | `harness/plans/platform.md` |
| D45 | SNS and SQS for conversation events | Kafka | Few events, and easier deletion. No replay. | `harness/plans/conversations.md` |
| D46 | CDK for everything, with separate stacks for conversations and training | Terraform; CloudFormation by hand | One tool. CDK is tied to AWS. | `harness/plans/conversations.md` |
| D47 | The ML service runs beside the API in the same task, and may stop without stopping it | Its own service behind another load balancer | No network hop and fewer parts to fail. Each API task carries its own model (about 0.8 GB). | `infra/cdk/lib/RegionStack.ts` |
| D48 | The load balancer checks `/health/live`, Route 53 checks `/health/ready` | The same check for both | A database outage moves users to the other region, and does not restart tasks for nothing | `infra/cdk/lib` |
| D49 | A NAT gateway in each of the 3 zones | One for all | Losing a zone does not cut off the others. Costs three times as much on AWS. | `infra/cdk/lib/RegionStack.ts` |
| D50 | Routing gets the load balancers as parameters | CDK cross-region references | The stacks deploy separately, with no hidden Lambda. The script must pass the values. | `infra/cdk/lib/GlobalStack.ts` |
| D51 | One queue message per paper | One per batch | One bad paper is set aside alone. More messages to pay for. | `src/publish.ts` |
| D52 | The worker does not read the queue while the database or the ML service is down | Let SQS retry | Each read uses one of 5 tries, so an outage of 25 minutes would set good papers aside | `src/ingest/consume.ts` |
| D53 | For the daily run, each region gets its papers from arXiv itself | One region fetches and copies through S3 | A failed region cannot stop the other. The regions can differ for a short time. | `infra/cdk/lib/RegionStack.ts` |
| D54 | `npm run load` stays, next to the queue | Queue only | Anyone can try the project without the emulator. Both use the same code to save. | `src/load.ts` |
| D56 | Take only the id from what the user sends | Open the link | Nobody can make our server open another address | `src/helpers/parseArxivId.ts` |
| D57 | One lookup worker per region, up to 10 ids per request | Several workers | arXiv allows one request every 3 seconds for all our machines. Up to 10 papers every 6 s per region. | `src/lookup.ts` |
| D58 | SNS copies a found paper to both regions | The worker writes to both queues | When one region is down, the other does not wait. SNS keeps trying for days. | `infra/cdk/lib/GlobalStack.ts` |
| D59 | Do not store who added a paper | Store the address | Personal data without a use. Abuse is only limited per minute. | `migrations/002_submissions.sql` |
| D62 | Author names count in BM25, and a query that is exactly a name or an arXiv id puts those papers first | Names only as a filter; names in the vectors | An author's paper is first in 100% of searches by full name, from 1%, and title searches are unchanged. A single word that papers also use as a normal word is not treated as a name. | `harness/FACTS.md` |
| D63 | PostgreSQL decides the filters, for BM25 and vectors | Filter in memory for BM25 | One set of rules. One more query when a filter is used. | `src/search/filters.ts` |
| D64 | Names are compared by lowercase words without accents, prepared in TypeScript | `unaccent` in PostgreSQL | "Godel" finds "Gödel". The same code prepares both sides. | `src/helpers/nameWords.ts` |
| D65 | Model work waits in a queue with priorities: searches, then reranking, then papers | Start every request at once; request limits in the API code | A flood no longer switches off search by meaning for everyone. In memory, because a user waits for the answer and a lost search can be repeated. | Author's idea, 2026-12-30. `ml/src/module/application/services/work_queue.py` |
| D66 | One slot is always kept for searches | Priorities only | Work that has started cannot be paused, and one reranking can take seconds | `harness/FACTS.md` |
| D67 | A full line answers 429, waiting too long answers 503 | One status for both | "Busy" must not open the circuit breaker, "stuck" must | `ml/src/routers/dependencies.py` |
| D68 | Limits per address in AWS WAF, not in the API | `@fastify/rate-limit` on searches | Refused before it costs us anything, and counted for all API copies together. Only on AWS. 60 and 10 per minute are guesses. | `infra/cdk/lib/RegionStack.ts` |
| D69 | Stay on ECS, no Kubernetes in this project | Kubernetes on a laptop with the emulator's queues; EKS | Author, 2026-12-30: Kubernetes fits a project with more changing traffic, or services in several clouds. The containers stay portable, but ECS, SQS, SNS, WAF and Route 53 tie the rest to AWS. | `infra/cdk` |
| D70 | Store which model version made each vector, and never compare or mix versions | Trust the fixed revision in the Docker image | Author's finding in the review, 2026-12-30: a new version makes search worse without any error. On a mismatch: keyword results, an error in the log, "degraded" in `/health/ready`, and the worker leaves papers in the queue. | `src/services/embedding/models.ts` |
| D71 | The embedding model is a setting: `harrier` on a Mac, `bge-small` in Docker and on AWS | One model everywhere; Qwen3-Embedding-4B | The author asked for a stronger model and a choice, 2026-12-30. Harrier found more than bge-small. The 4B model was no better and 4 times slower. | `harness/FACTS.md` |
| D72 | Vectors in their own table, with one HNSW index per model and exactly one active model | A column per model; replace the vectors | Author's idea of separate indexes. Models have different sizes, and switching back needs no new vectors. | `migrations/005_chunk_vectors.sql` |
| D73 | A model becomes active only when every chunk has its vector | Switch at once and fill in later | Papers without a vector would be missing from results. Until the switch, search gives keyword results. | `src/embed.ts` |
| D74 | Keep the dense weight at 0.6 with Harrier too | 0.8 or 0.9, the best on SciFact | +0.010 there, but on our own papers a surname with 2 title words finds the right one first in 83% instead of 91% | `harness/FACTS.md` |
| D75 | Chat answers come only from the abstracts of the 5 papers that search finds | Let the model use its own knowledge | Every answer can be checked. Questions that the abstracts do not cover get no answer. | `src/chat/prompt.ts` |
| D76 | `qwen3.5:4b` in Ollama writes the answers, behind a small interface | `gemma3:4b`, `gemma4:e2b` | The only one of three that refused all 12 questions without an answer. Bedrock can replace it with one function. | `harness/FACTS.md` |
| D77 | The sources are sent before the text, and stay when the model fails | One answer at the end | Something useful appears at once. A chat outage becomes a search, not an error. | `src/chat/answer.ts` |
| D78 | Server-sent events over `POST` | WebSocket; `GET` with `EventSource` | Text only flows one way, and a question in a URL would end up in logs | `src/routes/chat.ts` |
| D79 | SvelteKit for the page | Next.js | One page with changing text, and the API already exists, so server rendering and React's larger ecosystem would add little. Next.js is asked for in more jobs. | `web/` |
| D80 | The page is built to plain files | A Node server for the page | Nothing more to run or to fail. It could be served from S3 and CloudFront. | `web/vite.config.ts` |
| D81 | Full text only for CC BY and CC BY-SA. Anything else, or unknown, is a no | Also non-commercial licenses; every paper | Nobody can object to how we use it. About half of the stored papers keep only their abstract, the famous ones among them. | `src/services/papers/licenses.ts` |
| D82 | Licenses are looked up by their own command, not while a paper is saved | Ask during ingestion | The arXiv API that gives the papers does not give licenses. Ingestion stays as fast as it was, but new papers have no license until the command runs. | `src/licenses.ts` |
| D83 | Read arXiv's web version of a paper | The PDF; the LaTeX source | Sections, captions and formulas are already marked. A paper without a web version keeps only its abstract. | `src/services/papers/readFullText.ts` |
| D84 | Check the license again on the page itself | Trust the license we looked up | The page shows its own version and license, so the check is about exactly the text we store | `src/services/papers/fullText.ts` |
| D85 | Store whole sections. Search will cut them into smaller pieces | Store pieces of a fixed size | The best size is not known yet, and trying another one needs no new download. The text will exist twice. | `migrations/007_full_text.sql` |
| D86 | Leave out references, footnotes, acknowledgements, images and the cells of tables | Keep everything | Less noise. Numbers that are only in a table cannot be found. | `src/services/papers/readFullText.ts` |
| D87 | `parse5` reads the pages | `cheerio` | No known vulnerabilities on 2026-12-31, while the packages under `cheerio` had some. A few more lines of our own. | `package.json` |
| D88 | The page shows the real time of each stage, the models and every fallback | A page that hides them | The author asked for an honest page, 2026-12-31. Anyone can see how long each stage takes from outside. | `web/src/lib/Stages.svelte` |
| D89 | The times travel in the `Server-Timing` header | Extra fields in the answer | A web standard: the browser's developer tools show it too. The answer format stays the same. | `src/helpers/serverTiming.ts` |
| D90 | A search lives in the page address, a question does not | Both in the address | Searches can be shared and gone back to. Questions stay out of addresses and server logs (D78). | `web/src/routes/+page.ts` |
| D91 | Search starts with Enter, not while typing | Results for every letter | Every search uses the embedding model, and AWS WAF allows 60 per minute | `web/src/routes/+page.svelte` |
| D92 | Every action is in one command list, with single keys that can be switched off | Keys only | Easy to discover. Single keys can disturb screen readers and voice control (WCAG 2.1.4). | `web/src/routes/+layout.svelte` |
| D93 | Passages have their own tables | More rows in `chunks` | One chunk is still one paper, so nothing that uses abstracts had to change, and both can be compared | `migrations/008_passages.sql` |
| D94 | A paper is as near as its nearest text, the abstract or a passage | Add a second score for the full text | Same model, so the numbers can be compared. Added scores push down papers that have no full text. | `src/search/hybrid.ts` |
| D95 | Only vectors search the passages, not BM25 | Also a word index of the passages | The word index found 1 or 2 more of 27, but needs all passages in memory. Without the ML service, only the abstracts are searched. | `src/search/hybrid.ts` |
| D96 | Passages of at most 1,200 characters, never across two sections, without overlap | Other sizes; overlap | Every passage has one exact place to cite. Only this size was tried. | `src/ingest/cut.ts` |
| D97 | Chat keeps using only the abstracts for now | Give it the passages at once | Its answers are checked with their own questions first | `src/chat/find.ts` |
| D98 | Chat reads the 4 nearest passages of any paper and the abstracts of the 3 best papers. Replaces D75 and D97. | The nearest text of each of 5 papers; those and all 5 abstracts | These texts contain the facts for 23 of 24 questions about details, the others for 18. About a fifth more to read than before. | `src/chat/find.ts` |
| D99 | A citation number is one text, not one paper | One number per paper | The reader lands on the exact section. One paper can have several numbers, so the page shows them together under its title. | `src/chat/answer.ts` |
| D100 | The monitor is its own program and asks each part itself | A page in the API; Grafana and Prometheus | It still works when the API is down, and search does not depend on it. Two more services would be a lot for one laptop. | `src/monitor/` |
| D101 | The API only adds up numbers in memory, and the monitor compares two readings | Send an event for every request; read the logs | About a microsecond per request, and it does not matter whether anyone reads them | `src/plugins/activity.ts` |
| D102 | `GET /activity` answers only the same machine, by the address of the connection | A password; a second port | Nothing to set up and closed behind a load balancer. A proxy on the same machine must not forward it. | `src/plugins/activity.ts` |
| D103 | Suggestions come from the paper index in memory | A table of authors; a query for every letter | About 1 ms, no migration, and always the same papers as the search. Like the index itself, it must change for large collections. | `src/search/suggest.ts` |
| D104 | Spellings that differ only in accents or capitals are one author | Each spelling apart | "Kurt Gödel" and "Kurt Godel" are most likely the same name. Two people with the same name cannot be told apart. | `src/search/suggest.ts` |
| D105 | `authorName` is one whole name, `author` is words of one name | Only one of them | A tag must give exactly the papers it promised, and "chen" alone is still useful. Before, "Maria Chen" also allowed a paper by Maria Silva and Wei Chen. | `src/search/filters.ts` |
| D106 | AWS WAF counts suggestions apart, 300 per minute and address | Inside the 60 requests | Typing two or three names would use up the searches. 300 is a guess. | `infra/cdk/lib/RegionStack.ts` |
| D107 | A chosen tag leaves the text field and becomes a button above it | Keep `author:"Wei Chen"` in the text | Nobody has to learn a syntax, and only names that exist can be chosen. In the address, tags are the filters of the API. | `web/src/lib/TagField.svelte` |
| D108 | One tag of each kind | Several authors or topics | The API takes one. Two authors could mean "both" or "one of them", and the page would have to ask. | `web/src/lib/tags.ts` |
| D109 | Tags without words show the newest papers first | Require words; rank by the name of the tag | "Everything by this author" is a normal question. There is nothing to compare, so the page says how they are ordered. | `src/search/newest.ts` |
| D110 | The buttons under the field replace the filter form | Keep both | One way to narrow down, and it is visible without knowing `@`. Older links with `author=` still work. | `web/src/routes/+page.svelte` |
| D111 | In Ask, the tags limit which papers an answer may use | Only mention them to the model | The database decides, as in Search. A small model could ignore a tag. | `src/chat/find.ts` |
| D112 | The tags of Ask are in the page address, the question is not | Keep the tags in memory | They work as in Search: links, back and reload. A question stays out of addresses and logs (D78, D90). Each answer says which tags it was asked with. | `web/src/routes/ask/+page.svelte` |
| D113 | Authors and topics in results are links, loaded only on a click | Load on hover like other links | Each one is a search with the embedding model, and AWS WAF allows 60 per minute | `web/src/lib/PaperItem.svelte` |
| D114 | A result with more than 3 authors shows the first and the one in the tag. A button shows the rest. | Always show all | Some papers have dozens of authors, but the person who was searched for must be visible | `web/src/lib/tags.ts` |
| D115 | Temml draws the formulas, as MathML | KaTeX; MathJax | The smallest of the three, and the browser draws with a math font of the reader. The trade-off: formulas look a little different on each computer. | `web/src/lib/math/temml.ts` |
| D116 | `MATH_RENDERER` chooses `temml` or `katex` when the page is built | A switch on the page for each reader; only one renderer | Who runs the project decides, as with `EMBEDDING_MODEL`, and readers download only that one. A change needs a new build, and both must be kept up to date. | `web/vite.config.ts` |
| D117 | A small cross-encoder, `ettin-reranker-17m`, finds the sentence closest to the search | Words in common; the embedding model; the reranker we have | Right in 65% of 200 labelled claims, against 56% for words, and 50 times faster than the embedding model. One more model in the ML service (68 MB). | `harness/FACTS.md` |
| D118 | The sentence comes in a second request, with the ids of the passages | Inside `/search`; send the texts | Results never wait for it, and the model reads only what is stored. AWS WAF counts it apart (D121). | `src/routes/sentences.ts` |
| D119 | A sentence below a lowest score is not marked | Always mark the best one | The best sentence of a paper about something else misleads. The limit fits this model only. | `src/search/sentences.ts` |
| D120 | The preview starts at the marked sentence | Keep the start of the passage | Only two lines are shown, so the mark would often be hidden. The words before it are left out. | `web/src/lib/PassageText.svelte` |
| D121 | AWS WAF counts the sentence requests apart, 60 per minute and address, as many as searches | Inside the 60 requests; a higher limit for everything | The page sends at most one per search, so a reader never runs out of these first, and searches are not cut in half. The path must match exactly: anything else falls under the general limit. Both numbers are still guesses. | `infra/cdk/lib/RegionStack.ts` |
| D122 | At most 300 sentences for the model in one request | 1,000 | Few requests must not become much work. 10 results had at most 52, so 50 should have about 260 (estimated). Above that the last ones stay unmarked. | `src/search/sentences.ts` |
