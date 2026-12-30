import { BATCH_SIZE } from "@/constants";
import { pool } from "@/services/database";
import { embed } from "@/services/embedding";
import { logger } from "@/services/logger";
import { fetchPapers } from "@/services/papers";
import { storePapers } from "@/services/papers/store";

/** Loads papers directly, without a queue: `npm run load`. The queued way is publish.ts and worker.ts. */
async function main(): Promise<void> {
    const papers = await fetchPapers();
    logger.info({ papers: papers.length }, "fetched papers from arXiv");

    let inserted = 0;
    for (let i = 0; i < papers.length; i += BATCH_SIZE) {
        inserted += await storePapers(pool, papers.slice(i, i + BATCH_SIZE), embed);
        logger.info({ done: Math.min(i + BATCH_SIZE, papers.length), total: papers.length }, "loaded a batch");
    }
    logger.info({ inserted, alreadyLoaded: papers.length - inserted }, "load finished");
}

main()
    .catch((err) => {
        logger.error(err, "load failed");
        process.exitCode = 1;
    })
    .finally(() => pool.end());
