import type pg from "pg";

import { MARK_NOT_FOUND_SQL, REMOVE_SUBMISSION_SQL, SUBMISSION_STATUS_SQL, SUBMIT_SQL } from "@/constants";

export type PaperStatus = "ready" | "queued" | "not_found";

/** Undefined when nobody asked for this paper and we do not have it. */
export async function paperStatus(db: pg.Pool, arxivId: string): Promise<PaperStatus | undefined> {
    const { rows } = await db.query<{ status: PaperStatus }>(SUBMISSION_STATUS_SQL, [arxivId]);
    return rows[0]?.status;
}

/**
 * Asks for a paper. `enqueue` runs once, also when many users ask for the same paper at the
 * same time. After an hour it can be asked for again: it may exist by then, or have been lost.
 */
export async function submitPaper(
    db: pg.Pool,
    arxivId: string,
    enqueue: (arxivId: string) => Promise<void>,
): Promise<PaperStatus> {
    const current = await paperStatus(db, arxivId);
    if (current === "ready") return current;

    const { rowCount } = await db.query(SUBMIT_SQL, [arxivId]);
    if (rowCount === 0) return current ?? "queued"; // someone else asked for it within the hour
    try {
        await enqueue(arxivId);
    } catch (err) {
        // Not in the queue, so do not say that it is.
        await db.query(REMOVE_SUBMISSION_SQL, [arxivId]).catch(() => {});
        throw err;
    }
    return "queued";
}

export async function markNotFound(db: pg.Pool, arxivIds: string[]): Promise<void> {
    if (arxivIds.length > 0) await db.query(MARK_NOT_FOUND_SQL, [arxivIds]);
}
