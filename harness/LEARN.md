# To learn and answer at the end of the project

Kept by the agent, for the author. The [learning log](../docs/LEARNING_LOG.md) stays the author's own. Each topic has the decision, where
to look, and questions to answer in your own words.

## Limits per address: security and good behavior for users

Registered on 2027-01-02. Decisions D68, D106, D121 and D122.

The setup, from the outside to the inside:

| Layer | What it does | Where |
|---|---|---|
| AWS WAF | Counts each address per minute: 60 searches and other requests, 60 sentence requests, 300 suggestions, 10 reranks | `infra/cdk/lib/RegionStack.ts` |
| API | Refuses what is too long or has too many ids. Takes ids and not texts. At most 300 sentences for the model. | `src/routes/sentences.ts`, `src/search/sentences.ts` |
| ML service | A queue with priorities. One slot is always free for searches. | `ml/src/module/application/services/work_queue.py` |
| Page | When the marks are refused, the results stay and nothing is marked | `web/src/routes/+page.svelte` |

Questions:
1. Why does the sentence request have its own count, and not just a higher limit for everything?
2. Why is its limit the same as for searches? Who would notice a lower one, and who would profit from a higher one?
3. The path is compared exactly. What happens to `/search/%73entences`, and why is that the safe side?
4. What can one address still do with all its limits used up? What can 1,000 addresses do?
5. A university shares one address. What do its people see, and what would you change?
6. When WAF has an outage, requests pass. Why, and when would the opposite be right?
7. How would you replace the guessed numbers with measured ones?

## Postponed questions

- D115: why is Temml the default, and what do we give up?
- D116: is a setting for who runs the project enough, or does each reader need a switch?
- Keep, replace or remove the reranker? None of six gave a confirmed gain (`FACTS.md`).
- May `chunks.embedding` and `chunks.embedding_model` be dropped? They are unused since migration 005.
- The learning log entries.
