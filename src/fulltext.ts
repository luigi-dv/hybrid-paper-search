import { MISSING_FULL_TEXTS_SQL } from "@/constants";
import { isDatabaseUnavailable } from "@/helpers";
import { fillFullTexts, type OpenPaper } from "@/ingest/fullTexts";
import { pool } from "@/services/database";
import { logger } from "@/services/logger";
import { isArxivUnavailable } from "@/services/papers";
import { fetchFullText, saveFullText } from "@/services/papers/fullText";
import { allowsFullText } from "@/services/papers/licenses";

/** Gets the full text of every stored paper with an open license: `npm run fulltext`. Safe to run again. */
async function main(): Promise<void> {
    const { rows } = await pool.query<OpenPaper & { license: string }>(MISSING_FULL_TEXTS_SQL);
    const counts = await fillFullTexts(rows.filter((paper) => allowsFullText(paper.license)), {
        fetch: fetchFullText,
        save: (documentId, result) => saveFullText(pool, documentId, result),
        isOutage: (err) => isArxivUnavailable(err) || isDatabaseUnavailable(err),
        log: logger,
    });
    logger.info(counts, "full texts finished");
}

main()
    .catch((err) => {
        logger.error(err, "getting full texts failed");
        process.exitCode = 1;
    })
    .finally(() => pool.end());
