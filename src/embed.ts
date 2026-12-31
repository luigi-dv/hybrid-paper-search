import {
    BATCH_SIZE, INSERT_PASSAGE_VECTOR_SQL, INSERT_PASSAGES_SQL, INSERT_VECTOR_SQL, MISSING_PASSAGE_VECTORS_SQL,
    MISSING_VECTORS_SQL, UNCUT_PARTS_SQL,
} from "@/constants";
import { inTransaction, toVectorLiteral } from "@/helpers";
import { cut } from "@/ingest/cut";
import { pool } from "@/services/database";
import { embed } from "@/services/embedding";
import { activateModel, activeModel, addModel } from "@/services/embedding/models";
import { logger } from "@/services/logger";

/** Cuts new full texts into passages. */
async function cutParts(): Promise<void> {
    let parts = 0;
    // Always forward: a part without any words gets no passage, and must not come back.
    for (let last = "0"; ;) {
        const { rows } = await pool.query<{ id: string; content: string }>(UNCUT_PARTS_SQL, [last, 500]);
        if (rows.length === 0) break;
        last = rows.at(-1)?.id ?? last;
        await inTransaction(pool, async (client) => {
            for (const { id, content } of rows) await client.query(INSERT_PASSAGES_SQL, [id, cut(content)]);
        });
        parts += rows.length;
    }
    logger.info({ parts }, "parts cut into passages");
}

/** Makes the missing vectors of abstracts or of passages, and says how many. */
async function makeVectors(model: string, missing: string, insert: string): Promise<number> {
    let made = 0;
    for (;;) {
        const { rows } = await pool.query<{ id: string; content: string }>(missing, [model, BATCH_SIZE]);
        if (rows.length === 0) return made;
        const batch = await embed(rows.map((row) => row.content));
        if (batch.model !== model) throw new Error("The ML service changed its model. Start again.");
        await inTransaction(pool, async (client) => {
            for (const [i, row] of rows.entries()) {
                await client.query(insert, [row.id, model, toVectorLiteral(batch.embeddings[i] ?? [])]);
            }
        });
        made += rows.length;
        logger.info({ made }, "vectors made");
    }
}

/**
 * Makes everything searchable with the model that the ML service uses now: `npm run embed`. Run it after
 * `npm run fulltext`, and after changing the model. It makes only what is missing, so it can continue after a
 * stop, and switching back to an earlier model is quick.
 */
async function main(): Promise<void> {
    const { model, embeddings } = await embed(["size"]);
    await addModel(pool, { model, dimensions: embeddings[0]?.length ?? 0 });

    await cutParts();
    let abstracts = 0, passages = 0;
    do {
        abstracts += await makeVectors(model, MISSING_VECTORS_SQL, INSERT_VECTOR_SQL);
        passages += await makeVectors(model, MISSING_PASSAGE_VECTORS_SQL, INSERT_PASSAGE_VECTOR_SQL);
        // False when a paper was saved in the meantime. It has a vector of the old model only.
    } while (!(await inTransaction(pool, (client) => activateModel(client, model))));
    logger.info({ abstracts, passages, active: await activeModel(pool) }, "model active");
}

main()
    .catch((err) => {
        logger.error(err, "embed failed");
        process.exitCode = 1;
    })
    .finally(() => pool.end());
