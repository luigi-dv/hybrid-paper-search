import type pg from "pg";

import { INSERT_CHUNK_SQL, INSERT_DOCUMENT_SQL, INSERT_VECTOR_SQL } from "@/constants";
import { inTransaction, nameWords, toVectorLiteral } from "@/helpers";
import type { Embeddings } from "@/services/embedding";
import { activateModel, activeModel, addModel, checkModel, holdActiveModel, lockModels } from "@/services/embedding/models";
import type { Paper } from "@/types";

/**
 * Embeds and saves papers in one transaction: all of them or none. Papers that are already
 * stored are skipped, so doing the same work twice is safe. Returns how many were new.
 */
export async function storePapers(
    db: pg.Pool,
    papers: Paper[],
    embed: (texts: string[]) => Promise<Embeddings>,
): Promise<number> {
    if (papers.length === 0) return 0;
    // Before the transaction: the HTTP call is slow, and a transaction should
    // not hold a connection open while it waits.
    const texts = papers.map((paper) => `${paper.title}. ${paper.abstract}`);
    const { model, embeddings } = await embed(texts);

    // The first papers decide which model is active.
    if ((await activeModel(db)) === undefined) {
        await inTransaction(db, async (client) => {
            // The lock first: two workers may save the first papers at the same time.
            await lockModels(client);
            if ((await activeModel(client)) !== undefined) return;
            await addModel(client, { model, dimensions: embeddings[0]?.length ?? 0 });
            await activateModel(client, model);
        });
    }

    return inTransaction(db, async (client) => {
        checkModel(model, await holdActiveModel(client));
        let inserted = 0;
        for (const [i, paper] of papers.entries()) {
            const document = await client.query<{ id: string }>(INSERT_DOCUMENT_SQL, [
                paper.arxivId, paper.title, paper.authors, paper.publishedDate, paper.categories,
                paper.updatedDate, paper.doi, paper.journalRef, nameWords(paper.authors),
            ]);
            // No row came back: the paper was already there.
            const documentId = document.rows[0]?.id;
            if (documentId === undefined) continue;

            const embedding = embeddings[i];
            if (embedding === undefined) throw new Error(`No embedding for paper ${paper.arxivId}`);
            const chunk = await client.query<{ id: string }>(INSERT_CHUNK_SQL, [documentId, texts[i]]);
            await client.query(INSERT_VECTOR_SQL, [chunk.rows[0]?.id, model, toVectorLiteral(embedding)]);
            inserted++;
        }
        return inserted;
    });
}
