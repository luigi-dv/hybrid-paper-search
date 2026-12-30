# Plan: a reliable platform for millions of papers

Status: scope decided by the author on 2026-12-30. Slices 1 to 5 and 5b are done. The scale test (slice 6) is postponed by the author.

## Goal

A portfolio project that shows AI and infrastructure work end to end: fast, measured search over every
arXiv abstract (3,324,727 papers on 2026-12-29), chat with sources, and AWS infrastructure in two regions
that runs on a laptop with [AWS Emulator](https://github.com/aws/aws-emulator).

Not a research workspace: no library, notes, annotations or social features. What sets this project
apart is that its speed, search quality and recovery are measured, and anyone can repeat the tests.

Because it never runs on AWS, the README must say "designed for 99.99%", with the failure-test results.
It must not say "99.99% uptime".

## Decided by the author

| Question | Answer |
|---|---|
| Content | Abstracts only |
| Regions | In the European Union, with Route 53 sending each user to the best one |
| Where it runs | AWS Emulator, no AWS account |
| Audience | People who review the repo |
| Chunking model | Dropped |
| Chat | A small local model, called through the Bedrock API |
| Conversations | Interesting ones kept, private to the user: [conversations.md](conversations.md) |
| Scale test | 100,000 papers first |

The embedding model reads up to 512 tokens, which should hold nearly every abstract (check this in the
scale test). So there is no chunking model.

## What 99.99% means

At most 4.3 minutes of failure in a 30-day month. Nobody can fix a problem by hand in that time, so
every recovery must be automatic, including the rollback of a bad deployment.

What AWS commits to (service credits, not a guarantee), read on 2026-12-30:

| Service | Uptime | Condition |
|---|---|---|
| [Load balancer](https://aws.amazon.com/elasticloadbalancing/sla/), [ECS/Fargate](https://aws.amazon.com/ecs/sla/), [Aurora](https://aws.amazon.com/rds/aurora/sla/) | 99.99% each | Two or more zones |
| [OpenSearch](https://aws.amazon.com/opensearch-service/sla/) | 99.99% | Three zones with standby |
| [Lambda](https://aws.amazon.com/lambda/sla/), [API Gateway](https://aws.amazon.com/api-gateway/sla/) | 99.95% | Per region |
| [SQS, SNS](https://aws.amazon.com/messaging/sla/), [Bedrock](https://aws.amazon.com/bedrock/sla/), [CloudFront](https://aws.amazon.com/cloudfront/sla/) | 99.9% | Per region; CloudFront is global |

Load balancer, ECS and Aurora in a row multiply to **99.97%**, about 13 minutes a month. So:

1. The search path uses only 99.99% services, and as few as possible.
2. Bedrock, SQS and Lambda stay out of the search path. Search must answer without them.
3. One region can reach 99.99% in practice, but its SLAs do not add up to it. Two regions remove that limit.
4. Moving users to the other region takes about the DNS lifetime plus interval x threshold
   ([AWS](https://aws.amazon.com/blogs/aws/route-53-health-check-improvements-faster-interval-and-configurable-failover)):
   60 s + 10 s x 3 = 90 s. One failover uses a third of the month's 4.3 minutes.

Proposed targets, because one number for everything would be false:

| Part | Target | When a dependency fails |
|---|---|---|
| Search | 99.99% of requests succeed | No embeddings: BM25 only, and the answer says so |
| Chat | 99.9% | Another model or region, then search results without a written answer |
| Ingestion | New papers searchable within 24 hours | Messages wait in the queue; repeated failures go to a dead-letter queue |

## Architecture (proposal)

```
                 Route 53: lowest latency, skips a region whose health check fails
                        /                                        \
        eu-west-1 (Ireland)                                   eu-central-1 (Frankfurt)
        load balancer -> API (ECS, 3 zones)                   the same stack
                          |-> search index (its own copy)
                          |-> embedding model (optional, with a time limit)
                          |-> Bedrock, for chat only

Ingest  in each region, daily: Scheduler -> publisher -> SQS -> worker (ECS) -> embed -> that region's index
Add     user's link -> API -> SQS -> lookup worker asks arXiv -> SNS -> the paper queue of both regions
        A message that fails 5 times goes to a dead-letter queue.
Watch   JSON logs, metrics, traces -> CloudWatch -> alarms -> SNS
```

- **Each region has a complete index and never calls the other one during a search.** New
  papers reach both regions through queues, which is simpler than a replicated database.
- **The regions are a list in the CDK code.** Two to start (proposal: Ireland for the west, Frankfurt for the
  centre). Stockholm, Milan or Spain can be added, but each one is another full copy to run and pay for.
  The emulator cannot measure latency between countries.
- **The search path is synchronous and small. Everything slow goes through queues.**

## Search at this size

- The in-memory BM25 index does not scale: it took 411 ms for 5,183 texts, so about 4 minutes for
  3.3 million if it grows in line, on every instance and on every change.
- Vectors for all abstracts: 3.3 million x 384 numbers is 5.1 GB, or 2.6 GB as `halfvec`, before the
  index. That fits in memory.
- Candidates: Aurora with pgvector plus a BM25 extension, or OpenSearch (BM25 and vectors in one).
  Aurora has `pg_textsearch` only in the
  [PostgreSQL 19 preview](https://aws.amazon.com/about-aws/whats-new/2026/12/amazon-aurora-postgresql-19-rds-database-preview/).
- **Decide by measuring**, on the same abstracts: p50 and p99, recall against exact search, memory, build time.

## AWS Emulator

Released by AWS on 2026-11-11, CC0 licence, no account. The agent's first comparison missed it.
AWS publishes [test results per release](https://github.com/aws/aws-emulator/releases). For v1.0.1511
(2026-12-30), the behaviour tests that pass, by service:

| Service | Pass | Service | Pass |
|---|---|---|---|
| EventBridge Scheduler | 96% | EventBridge | 89% |
| SNS | 92% | CloudWatch Logs | 88% |
| SQS | 91% | Lambda, Route 53 | 86% |
| CloudWatch | 91% | Load balancer | 83% |
| OpenSearch | 91% | ECS | 82% |
| | | CloudFormation | 62% |
| | | Bedrock Runtime | 59% |

Single tests that matter here and pass: Route 53 latency routing and failover, dead-letter queues, an
ECS task from an ECR image, BM25 order and vector search in OpenSearch. One that fails:
load balancer errors -> alarm -> SNS -> SQS.

### What our own check found (v1.0.1511)

`infra/emulator/check/all.sh` runs four checks in about 25 seconds. All pass:

| Check | Result |
|---|---|
| Queue -> Lambda -> dead-letter queue | The bad message moved after exactly 2 tries, the good one ran once |
| Metric -> alarm -> SNS -> SQS | Notification received |
| Route 53 failover | The user moves to the second region when the first is unhealthy |
| ECS behind a load balancer, one task killed | Replaced in 9 s, 104 requests, 0 failed. **A small stand-in server, not our API.** |

What does not work, and AWS's scores did not show:
- **Our API image does not run on the emulated ECS.** The emulator runs `node` with its own engine and cannot
  start our image. It still reported the task as running and healthy, while every request got a 502.
- **Lambda cannot reach anything outside the emulator,** so not arXiv, our database or the ML service.
- Route 53 ignores where a user's address is. Only a user near us-east-1 can be tested.
- **It runs at most 8 container programs at once** and reports the rest as healthy without starting them. Found when
  the worker was added and the service check failed. Idle stand-ins now leave room.
- Images must be built with `--provenance=false`, or the start command is not found.

### What this means for the design

- **The infrastructure is defined once in CDK and deployed to the emulator.** This proves that the
  definitions are accepted and that queues, alarms and routing rules work together.
- **Our real API, ML service and database run next to it in Docker Compose,** once per region, and use the
  emulated SQS, S3 and CloudWatch. A small local router stands in for Route 53 in the failure tests.
- **Ingestion runs in a worker container that reads the queue, not in Lambda.** The same image then runs on a
  laptop and on ECS.

Limits, from the [user guide](https://docs.aws.amazon.com/emulator/latest/userguide/what-is-service.html):
- One region per emulator, so two regions means two emulators.
- Everything is in memory, and it is not tested for load or long runs. **Speed and load tests therefore
  run on our own containers, not in the emulator.**
- "Don't use AWS Emulator to test whether your application is secure."
- `infra/emulator/Dockerfile` installs the latest version. A way to pin one was not found.

## Slices

Each one is reviewed before the next starts.

1. **Logs, request ids, health checks, database timeouts.** Built.
2. **Close the gaps slice 1 found.** Done, see below.
3. **Emulator check.** Done, see above.
4. **Infrastructure as code** in AWS CDK (TypeScript), one stack used for both regions. Done, see below.
5. **Ingestion through the queue,** safe to repeat, within arXiv's request limit. Done, see below.
   **5b. Users add papers by link.** Done, see below.
6. *Postponed.* **Scale test:** 100,000 abstracts first, PostgreSQL against OpenSearch. Decides the index.
7. **Metrics, traces and alarms** on the targets above, and a dashboard.
8. **Failure tests:** stop a database, the ML service and a whole region under load, and count failed requests.
9. **Chat** with sources, through the Bedrock API.
   **9b. Full text** of papers that users add, openly licensed ones only: sections, and figures with their captions and the
   paragraph that mentions them. No OCR.
10. **Private conversations** and their signals: [conversations.md](conversations.md).

## Slice 5b: users add papers

The author chose this over a bulk import. `POST /papers` takes an arXiv link, DOI or id. `GET /papers/status` says
`queued`, `ready` or `not_found`. The daily run stays, or search would start nearly empty.

Tested on 2026-12-30 with the real API and workers, real arXiv, and the queues and topic of the deployed stack:

| Request | Result |
|---|---|
| 5 real papers, as link, PDF link, DOI and old id | Searchable within about 6 s, 3 of them the first result for a matching question |
| A paper that does not exist | `not_found` after 5.7 s |
| A link to another site | Refused with 400, nothing is opened |
| More than 10 requests in a minute | 429 |

Most of the wait is arXiv's limit of one request every 3 seconds.

Found on the way:
- **SNS dropped every paper without an error.** The queue only accepted encrypted connections, and the emulator treats
  its own deliveries as unencrypted. The rule is now off in the emulator only. A new alarm watches failed deliveries.
- Delivery to the other region is defined and tested in the template only, because the emulators cannot reach each other.

Known limits:
- The status is per region. A user who moves to the other region gets 404 until the paper is there.
- A paper lost on the way stays `queued` for an hour. Then it can be asked for again.
- The limit of 10 per minute counts per API task, so 3 tasks allow up to 30. WAF now also limits each address to 60 requests per minute.
- **Do not claim "millions of papers" anywhere** until the scale test is done.

## Slice 5: ingestion

`src/publish.ts` puts one message per paper in the queue, `src/worker.ts` embeds and saves them. Tested on
2026-12-30 with the real programs, 300 real papers, the emulated SQS and the local database:

| Broken on purpose | Result |
|---|---|
| Worker killed (`kill -9`) after 50 papers | Another one continued |
| ML service killed for about 10 s | The worker stopped reading the queue and continued by itself |
| Two bad messages among the good ones | Both in the dead-letter queue, after 3 tries in this test |
| Total | 300 of 300 papers saved, none twice |
| The same 300 queued again | 0 new |

One batch of 10 takes about 0.13 s on an Apple GPU, so about 75 papers per second and 100,000 in about 22 minutes.
On a CPU container it was 26 texts per second, so more than an hour.

For the scale test:
- The arXiv search API is not meant for 100,000 papers. Use its bulk metadata (OAI-PMH or the Kaggle file).
- The API rebuilds its BM25 index after every new batch. This does not matter for 300 papers, but will for 100,000.
- The worker in the emulated regions is a stand-in, like the API.

## Slice 4: infrastructure

`infra/cdk`: per region a network over 3 zones, load balancer, API service with the ML service beside it,
scaling from 3 to 12 tasks, automatic rollback, paper queue with a dead-letter queue, 6 alarms (one added in slice 5), 30 days of logs.
Route 53 is a separate stack.

Measured on 2026-12-30, on fresh emulators, with stand-in servers and not our API:

| Check | Result |
|---|---|
| Deploy both regions and the routing | 38 s, 3 of 3 tasks healthy in each |
| Stop all of Ireland | Its Route 53 health check failed after 8 s (the emulator's time). Frankfurt: 24 requests, 0 failed. |
| Start it again | Answers after 2 s |

Found by deploying, and not visible in the template tests before:
- **The service started before its private subnets had a route out.** Its tasks failed 3 times and ECS gave
  up. AWS creates resources in the same order, so this would likely fail there too. Fixed, with a test.
- The emulator refuses two latency records with one name as separate resources. They are now one group.

Not covered:
- **No search index yet** (slice 6), so on AWS `/health/ready` would answer 503.
- Users moving between the two deployed regions: the emulators cannot reach each other. `check/routing.sh`
  tests the move with its own records.
- HTTPS is defined and tested in the template, but not deployed: it needs a certificate.
- `aws-cdk-lib` 2.280.0 contains a `minimatch` with a moderate advisory (GHSA-p9q2-3w37-w9wr). It runs only when
  we build templates, on our own input. Update when AWS releases a fix.

## Slice 2: gaps closed

| Gap | Now |
|---|---|
| The ML service contacted huggingface.co at every start | The embedding model is in the image, at a fixed revision. Built and started without a network. |
| A database outage showed internal error text with a 500 | 503 without details, 500 for bugs, also without details |
| A hung ML service cost every search 5 s | After 3 failures in a row, searches skip it for 10 s, then one tries again |
| `/embed` printed progress bars into the logs | Off |

The first 3 searches wait for the time limit. It was 5 s and is now 1 s (D39), set with
`EMBED_QUERY_TIMEOUT_MS`. An embedding takes about 13 ms, and the first one after a start took 0.6 s.
