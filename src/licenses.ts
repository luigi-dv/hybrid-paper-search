import { MISSING_LICENSES_SQL, SAVE_LICENSES_SQL } from "@/constants";
import { fillLicenses } from "@/ingest/licenses";
import { pool } from "@/services/database";
import { logger } from "@/services/logger";
import { fetchLicense, listLicenses } from "@/services/papers/licenses";

/** Looks up the license of every stored paper that has none yet: `npm run licenses`. Safe to run again. */
async function main(): Promise<void> {
    const { rows } = await pool.query<{ arxivId: string; publishedDate: string }>(MISSING_LICENSES_SQL);
    let saved = 0;
    const missing = await fillLicenses(rows, { list: listLicenses, find: fetchLicense }, async (found) => {
        await pool.query(SAVE_LICENSES_SQL, [[...found.keys()], [...found.values()]]);
        saved += found.size;
        logger.info({ saved, total: rows.length }, "licenses saved");
    });
    if (missing.length > 0) logger.warn({ missing }, "arXiv does not have these papers");
    logger.info({ saved }, "licenses finished");
}

main()
    .catch((err) => {
        logger.error(err, "looking up licenses failed");
        process.exitCode = 1;
    })
    .finally(() => pool.end());
