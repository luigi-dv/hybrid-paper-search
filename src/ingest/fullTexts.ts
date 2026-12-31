import type { FastifyBaseLogger } from "fastify";

import type { FullTextResult } from "@/types";

export interface OpenPaper {
    id: string;
    arxivId: string;
}

interface Steps {
    fetch: (arxivId: string) => Promise<FullTextResult>;
    save: (documentId: string, result: FullTextResult) => Promise<void>;
    /** True when a service is down, and not only this paper is a problem. */
    isOutage: (err: unknown) => boolean;
    log: FastifyBaseLogger;
}

/**
 * Gets the full text of these papers one by one, and saves each at once, so the next run continues where this
 * one stopped. A paper that fails is asked for again in the next run. An outage stops the run.
 */
export async function fillFullTexts(papers: OpenPaper[], { fetch, save, isOutage, log }: Steps): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const [i, { id, arxivId }] of papers.entries()) {
        let status: string;
        try {
            const result = await fetch(arxivId);
            await save(id, result);
            status = result.status;
        } catch (err) {
            if (isOutage(err)) throw err;
            log.error({ err, arxivId }, "full text failed");
            status = "failed";
        }
        counts[status] = (counts[status] ?? 0) + 1;
        log.info({ arxivId, status, done: i + 1, total: papers.length }, "full text");
    }
    return counts;
}
