import { ARXIV_IDS_PER_REQUEST, MISSING_METADATA_SQL, UPDATE_METADATA_SQL } from "@/constants";
import { nameWords } from "@/helpers";
import { pool } from "@/services/database";
import { logger } from "@/services/logger";
import { fetchPapersById } from "@/services/papers";

/** Fills in the metadata of papers that were stored before migration 003. Safe to run again. */
async function main(): Promise<void> {
    const { rows } = await pool.query<{ arxivId: string }>(MISSING_METADATA_SQL);
    let updated = 0;
    for (let i = 0; i < rows.length; i += ARXIV_IDS_PER_REQUEST) {
        const papers = await fetchPapersById(rows.slice(i, i + ARXIV_IDS_PER_REQUEST).map((row) => row.arxivId));
        for (const { arxivId, categories, updatedDate, doi, journalRef, authors } of papers) {
            await pool.query(UPDATE_METADATA_SQL, [arxivId, categories, updatedDate, doi, journalRef, nameWords(authors)]);
        }
        updated += papers.length;
        logger.info({ updated, total: rows.length }, "metadata added");
    }
}

main()
    .catch((err) => {
        logger.error(err, "backfill failed");
        process.exitCode = 1;
    })
    .finally(() => pool.end());
