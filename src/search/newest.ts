import type pg from "pg";

import { timed } from "@/helpers";
import type { PaperIndex } from "@/services/paperIndex";
import type { IndexedChunk } from "@/types";

import { allowedDocs, filterParams, type SearchFilters } from "./filters";

export interface Newest {
    strategy: "newest";
    reranked: false;
    results: (Pick<IndexedChunk, "arxivId" | "title" | "authors" | "publishedDate" | "categories"> & { score: number })[];
    timings: Record<string, number>;
}

/** Filters without words, such as one author: there is nothing to compare, so the newest papers come first. Undefined without filters. */
export async function newestPapers(db: pg.Pool, index: PaperIndex, filters: SearchFilters, limit: number): Promise<Newest | undefined> {
    const timings: Record<string, number> = {};
    const params = filterParams(filters, index);
    if (params === undefined) return undefined;
    const allowed = await timed(timings, "filter", () => allowedDocs(db, index, params));
    const results = [...allowed]
        .flatMap((doc) => index.chunks[doc] ?? [])
        .sort((a, b) => b.publishedDate.localeCompare(a.publishedDate) || b.arxivId.localeCompare(a.arxivId))
        .slice(0, limit)
        .map(({ arxivId, title, authors, publishedDate, categories }) => ({ arxivId, title, authors, publishedDate, categories, score: 0 }));
    return { strategy: "newest", reranked: false, results, timings };
}
