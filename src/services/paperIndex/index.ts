import type pg from "pg";

import { CHUNKS_VERSION_SQL, SELECT_CHUNKS_SQL } from "@/constants";
import { Bm25Index, tokenize } from "@/search/bm25";
import { type Author, authorsOf, categoriesOf, type Category } from "@/search/suggest";
import type { IndexedChunk } from "@/types";

export interface PaperIndex {
    chunks: IndexedChunk[];
    /** chunk id -> position in `chunks`, which is the document number in BM25 hits */
    position: Map<string, number>;
    /** Title, abstract and author names. */
    bm25: Bm25Index;
    /** Every stemmed word of the titles and abstracts, without the names. */
    contentTerms: Set<string>;
    /** Every author and category, the one with the most papers first. */
    authors: Author[];
    categories: Category[];
}

/**
 * Keeps a BM25 index of all chunks in memory. Returns a function that gives the
 * current index. It asks PostgreSQL for a cheap version first, and builds again
 * only when chunks were added or removed, so new papers need no restart.
 */
export function createPaperIndex(db: pg.Pool): () => Promise<PaperIndex> {
    let current: { version: string; index: Promise<PaperIndex> } | undefined;

    return async () => {
        const { rows } = await db.query<{ version: string }>(CHUNKS_VERSION_SQL);
        const version = rows[0]?.version ?? "";
        if (current?.version !== version) {
            // The promise is stored, not the result: requests that arrive during
            // the build wait for the same one.
            const entry = { version, index: build(db) };
            current = entry;
            entry.index.catch(() => {
                if (current === entry) current = undefined; // try again next time
            });
        }
        return current.index;
    };
}

async function build(db: pg.Pool): Promise<PaperIndex> {
    const { rows: chunks } = await db.query<IndexedChunk>(SELECT_CHUNKS_SQL);
    return {
        chunks,
        position: new Map(chunks.map((chunk, i) => [chunk.chunkId, i])),
        bm25: new Bm25Index(chunks.map((chunk) => `${chunk.content} ${chunk.authors.join(" ")}`)),
        contentTerms: new Set(chunks.flatMap((chunk) => tokenize(chunk.content))),
        authors: authorsOf(chunks),
        categories: categoriesOf(chunks),
    };
}
