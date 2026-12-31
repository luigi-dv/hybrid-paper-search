import { BATCH_SIZE, INSERT_VECTOR_SQL, MISSING_VECTORS_SQL } from "@/constants";
import { inTransaction, toVectorLiteral } from "@/helpers";
import { pool } from "@/services/database";
import { embed } from "@/services/embedding";
import { activateModel, activeModel, addModel } from "@/services/embedding/models";
import { logger } from "@/services/logger";

/**
 * Switches search to the model that the ML service uses now: `npm run embed`. Makes only the missing
 * vectors, so it can continue after a stop, and switching back to an earlier model is quick.
 */
async function main(): Promise<void> {
    const { model, embeddings } = await embed(["size"]);
    await addModel(pool, { model, dimensions: embeddings[0]?.length ?? 0 });

    let made = 0;
    do {
        for (;;) {
            const { rows } = await pool.query<{ id: string; content: string }>(MISSING_VECTORS_SQL, [model, BATCH_SIZE]);
            if (rows.length === 0) break;
            const batch = await embed(rows.map((row) => row.content));
            if (batch.model !== model) throw new Error("The ML service changed its model. Start again.");
            await inTransaction(pool, async (client) => {
                for (const [i, row] of rows.entries()) {
                    await client.query(INSERT_VECTOR_SQL, [row.id, model, toVectorLiteral(batch.embeddings[i] ?? [])]);
                }
            });
            made += rows.length;
            logger.info({ made }, "vectors made");
        }
        // False when a paper was saved in the meantime. It has a vector of the old model only.
    } while (!(await inTransaction(pool, (client) => activateModel(client, model))));
    logger.info({ made, active: await activeModel(pool) }, "model active");
}

main()
    .catch((err) => {
        logger.error(err, "embed failed");
        process.exitCode = 1;
    })
    .finally(() => pool.end());
