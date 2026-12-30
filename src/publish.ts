import { requireEnv } from "@/helpers";
import { createSqsQueue } from "@/ingest/queue";
import { logger } from "@/services/logger";
import { fetchPapers } from "@/services/papers";

/** Puts the newest papers from arXiv in the queue. Safe to repeat: the worker skips papers it already has. */
async function main(): Promise<void> {
    const queue = createSqsQueue(requireEnv("PAPERS_QUEUE_URL"));
    const papers = await fetchPapers();
    await queue.send(papers.map((paper) => JSON.stringify(paper)));
    logger.info({ papers: papers.length }, "papers queued");
}

main().catch((err) => {
    logger.error(err, "publishing failed");
    process.exitCode = 1;
});
