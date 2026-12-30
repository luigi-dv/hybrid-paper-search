import type pg from "pg";

import {
    HYBRID_DENSE_WEIGHT,
    HYBRID_DEPTH,
    nearestFilteredSql,
    nearestSql,
    RERANK_DEPTH,
    SET_EF_SEARCH_SQL,
    SET_ITERATIVE_SCAN_SQL,
} from "@/constants";
import { inTransaction, sortHits, timed, toVectorLiteral } from "@/helpers";
import { namedPapers, promote } from "@/search/exact";
import { allowedDocs, filterParams, type SearchFilters } from "@/search/filters";
import { weighted } from "@/search/fusion";
import { activeModel, checkModel, type StoredModel } from "@/services/embedding/models";
import type { MlClient } from "@/services/ml";
import type { PaperIndex } from "@/services/paperIndex";
import type { Hit, IndexedChunk, SearchResult } from "@/types";

export interface HybridOptions {
    limit: number;
    rerank: boolean;
    filters?: SearchFilters;
    /** Called when the ML service fails and the search continues without it. */
    onFailure: (err: unknown, message: string) => void;
}

export type HybridResult = SearchResult & Pick<IndexedChunk, "authors" | "publishedDate" | "categories">;

export interface HybridResponse {
    /** "bm25" when the query could not be embedded. */
    strategy: "hybrid" | "bm25";
    reranked: boolean;
    results: HybridResult[];
    /** How many papers the query named directly, by id or author. */
    named: number;
    /** Milliseconds per stage, for the log. */
    timings: Record<string, number>;
}

/**
 * BM25 and vector search merged with weighted fusion, and reranked on request.
 * The ML service is optional: without it the answer is BM25 only.
 */
export async function hybridSearch(
    db: pg.Pool,
    index: PaperIndex,
    ml: MlClient,
    query: string,
    { limit, rerank, filters = {}, onFailure }: HybridOptions,
): Promise<HybridResponse> {
    let strategy: HybridResponse["strategy"] = "bm25";
    const timings: Record<string, number> = {};
    const params = filterParams(filters);
    const allowed = params && await timed(timings, "filter", () => allowedDocs(db, index, params));
    if (allowed?.size === 0) return { strategy, reranked: false, results: [], named: 0, timings };

    let hits = await timed(timings, "bm25", () => index.bm25.search(query, HYBRID_DEPTH, allowed));

    let vector: number[] | undefined;
    // Undefined only while no paper is stored.
    const active = await activeModel(db);
    try {
        const embedded = await timed(timings, "embed", () => ml.embedQuery(query));
        checkModel(embedded.model, active);
        vector = embedded.vector;
    } catch (err) {
        onFailure(err, "no usable query vector, using BM25 only");
    }
    if (vector !== undefined && active !== undefined) {
        const queryVector = vector;
        const dense = await timed(timings, "vector", () => nearest(db, index, active, queryVector, params));
        hits = weighted(hits, dense, HYBRID_DENSE_WEIGHT);
        strategy = "hybrid";
    }

    let reranked = false;
    if (rerank && hits.length > 0) {
        // Only these can move up. Enough of them to fill the page.
        const candidates = hits.slice(0, Math.max(RERANK_DEPTH, limit));
        try {
            const texts = candidates.map((hit) => index.chunks[hit.doc]?.content ?? "");
            const scores = await timed(timings, "rerank", () => ml.rerank(query, texts));
            hits = sortHits(candidates.map(({ doc }, i) => ({ doc, score: scores[i] ?? 0 })));
            reranked = true;
        } catch (err) {
            onFailure(err, "reranker failed, keeping the first order");
        }
    }

    // Last, so that neither the vectors nor the reranker can push them down.
    const named = namedPapers(index, query).filter((doc) => !allowed || allowed.has(doc));
    hits = promote(hits, named);

    const results = hits.slice(0, limit).flatMap(({ doc, score }) => {
        const chunk = index.chunks[doc];
        if (chunk === undefined) return [];
        const { arxivId, title, authors, publishedDate, categories } = chunk;
        return [{ arxivId, title, authors, publishedDate, categories, score }];
    });
    return { strategy, reranked, results, named: named.length, timings };
}

async function nearest(
    db: pg.Pool, index: PaperIndex, active: StoredModel, vector: number[], filter?: unknown[],
): Promise<Hit[]> {
    return inTransaction(db, async (client) => {
        await client.query(SET_EF_SEARCH_SQL, [String(HYBRID_DEPTH)]);
        if (filter) await client.query(SET_ITERATIVE_SCAN_SQL);
        const { rows } = await client.query<{ chunkId: string; score: number }>(
            filter ? nearestFilteredSql(active) : nearestSql(active),
            [...(filter ?? []), toVectorLiteral(vector), HYBRID_DEPTH],
        );
        return rows.flatMap(({ chunkId, score }) => {
            // A chunk added after the index was built is found by the next request.
            const doc = index.position.get(chunkId);
            return doc === undefined ? [] : [{ doc, score }];
        });
    });
}
