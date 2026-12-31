import { LOOKUP_PAUSE_MS } from "@/constants";
import { isDatabaseUnavailable, requireEnv } from "@/helpers";
import { consume } from "@/ingest/consume";
import { lookUp, parseLookup } from "@/ingest/lookup";
import { createSqsQueue } from "@/ingest/queue";
import { stopSignal } from "@/ingest/stopSignal";
import { createTopic } from "@/ingest/topic";
import { pool } from "@/services/database";
import { logger } from "@/services/logger";
import { fetchPapersById, isArxivUnavailable } from "@/services/papers";
import { markNotFound } from "@/services/papers/submissions";

/** Checks with arXiv the papers that users asked for. Run only one: arXiv limits requests per person, not per process. */
const publish = createTopic(requireEnv("NEW_PAPERS_TOPIC_ARN"));
let arxivDown = false;

await consume({
    queue: createSqsQueue(requireEnv("LOOKUPS_QUEUE_URL")),
    parse: parseLookup,
    nameOf: (arxivId) => arxivId,
    process: (arxivIds) => lookUp(arxivIds, {
        find: fetchPapersById,
        publish: (papers) => publish(papers.map((paper) => JSON.stringify(paper))),
        markNotFound: (missing) => markNotFound(pool, missing),
    }),
    isOutage: (err) => {
        const arxiv = isArxivUnavailable(err);
        arxivDown ||= arxiv;
        return arxiv || isDatabaseUnavailable(err);
    },
    async ready() {
        try {
            await pool.query("SELECT 1");
            // Asking arXiv costs one of our requests, so only after a failure. Any paper will do.
            if (arxivDown) await fetchPapersById(["1706.03762"]);
            arxivDown = false;
            return true;
        } catch {
            return false;
        }
    },
    log: logger,
    pauseMs: LOOKUP_PAUSE_MS,
}, stopSignal());
await pool.end();
