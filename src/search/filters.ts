import type pg from "pg";

import { FILTERED_CHUNKS_SQL } from "@/constants";
import { nameWords } from "@/helpers";
import type { PaperIndex } from "@/services/paperIndex";

/** What a user can narrow a search down to. Everything is optional. */
export interface SearchFilters {
    category?: string;
    author?: string;
    yearFrom?: number;
    yearTo?: number;
}

/** The first four parameters of the filtered queries, or undefined without filters. */
export function filterParams({ category, author, yearFrom, yearTo }: SearchFilters): unknown[] | undefined {
    const params = [
        category ?? null,
        author === undefined ? null : nameWords(author),
        yearFrom === undefined ? null : `${yearFrom}-01-01`,
        yearTo === undefined ? null : `${yearTo}-12-31`,
    ];
    return params.some((param) => param !== null) ? params : undefined;
}

/** The documents that the filters allow. PostgreSQL decides, so BM25 and vectors follow the same rules. */
export async function allowedDocs(db: pg.Pool, index: PaperIndex, params: unknown[]): Promise<Set<number>> {
    const { rows } = await db.query<{ chunkId: string }>(FILTERED_CHUNKS_SQL, params);
    return new Set(rows.flatMap(({ chunkId }) => index.position.get(chunkId) ?? []));
}
