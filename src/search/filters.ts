import type pg from "pg";

import { FILTERED_CHUNKS_SQL } from "@/constants";
import { nameWords } from "@/helpers";
import { isSameName } from "@/search/suggest";
import type { PaperIndex } from "@/services/paperIndex";

/** What a user can narrow a search down to. Everything is optional. */
export interface SearchFilters {
    category?: string;
    /** Words of one name: "chen" allows every Chen. */
    author?: string;
    /** One whole name, as `/suggest/authors` gives it. */
    authorName?: string;
    yearFrom?: number;
    yearTo?: number;
}

/** The first five parameters of the filtered queries, or undefined without filters. */
export function filterParams({ category, author, authorName, yearFrom, yearTo }: SearchFilters, { authors }: PaperIndex): unknown[] | undefined {
    const byName = author !== undefined || authorName !== undefined;
    const words = nameWords([author ?? "", authorName ?? ""]);
    const params = [
        category ?? null,
        byName ? words : null,
        yearFrom === undefined ? null : `${yearFrom}-01-01`,
        yearTo === undefined ? null : `${yearTo}-12-31`,
        byName
            ? authors
                .filter((one) => words.every((word) => one.words.includes(word)) && (authorName === undefined || isSameName(one.words, authorName)))
                .flatMap(({ spellings }) => spellings)
            : null,
    ];
    return params.some((param) => param !== null) ? params : undefined;
}

/** The documents that the filters allow. PostgreSQL decides, so BM25 and vectors follow the same rules. */
export async function allowedDocs(db: pg.Pool, index: PaperIndex, params: unknown[]): Promise<Set<number>> {
    const { rows } = await db.query<{ chunkId: string }>(FILTERED_CHUNKS_SQL, params);
    return new Set(rows.flatMap(({ chunkId }) => index.position.get(chunkId) ?? []));
}
