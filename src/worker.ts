import { EMBED_BATCH_TIMEOUT_MS, WORKER_PAUSE_MS } from "@/constants";
import { isDatabaseUnavailable, requireEnv } from "@/helpers";
import { consume } from "@/ingest/consume";
import { parsePaper } from "@/ingest/parsePaper";
import { createSqsQueue } from "@/ingest/queue";
import { stopSignal } from "@/ingest/stopSignal";
import { checkMl } from "@/routes/health";
import { pool } from "@/services/database";
import { embed } from "@/services/embedding";
import { ModelMismatchError } from "@/services/embedding/models";
import { logger } from "@/services/logger";
import { isMlUnavailable } from "@/services/ml/postMl";
import { storePapers } from "@/services/papers/store";

/** Reads papers from the queue, embeds them and saves them, until it is told to stop. */
async function ready(): Promise<boolean> {
    try {
        await checkMl(pool); // also asks the database
        return true;
    } catch (err) {
        logger.warn(err, "not ready");
        return false;
    }
}

await consume({
    queue: createSqsQueue(requireEnv("PAPERS_QUEUE_URL")),
    parse: parsePaper,
    nameOf: (paper) => paper.arxivId,
    process: async (papers) => ({
        inserted: await storePapers(pool, papers, (texts) => embed(texts, false, EMBED_BATCH_TIMEOUT_MS)),
    }),
    isOutage: (err) => 
        isDatabaseUnavailable(err) || isMlUnavailable(err) || err instanceof ModelMismatchError,
    ready,
    log: logger,
    pauseMs: WORKER_PAUSE_MS,
}, stopSignal());
await pool.end();
