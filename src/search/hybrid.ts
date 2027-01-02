import type pg from "pg";

import {
    HYBRID_DENSE_WEIGHT,
    HYBRID_DEPTH,
    nearestFilteredSql,
    nearestPassagesSql,
    nearestSql,
    RERANK_DEPTH,
    SELECT_PASSAGES_SQL,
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
import type { Hit, IndexedChunk, Passage, SearchResult } from "@/types";

export interface HybridOptions {
    limit: number;
    rerank: boolean;
    filters?: SearchFilters;
    /** Also search the full text of open papers. */
    fullText?: boolean;
    /** Called when the ML service fails and the search continues without it. */
    onFailure: (err: unknown, message: string) => void;
}

export type HybridResult = SearchResult & Pick<IndexedChunk, "authors" | "publishedDate" | "categories"> & {
    /** Only when a part of the full text is nearer to the query than the abstract. */
    passage?: Passage & { id: string };
};

export interface HybridResponse {
    /** "bm25" when the query could not be embedded. */
    strategy: "hybrid" | "bm25";
    reranked: boolean;
    results: HybridResult[];
    /** The ids of the nearest passages of any paper, best first. Several can be of the same paper. */
    passageIds: string[];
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
    { limit, rerank, filters = {}, fullText = false, onFailure }: HybridOptions,
): Promise<HybridResponse> {
    let strategy: HybridResponse["strategy"] = "bm25";
    const timings: Record<string, number> = {};
    const params = filterParams(filters, index);
    const allowed = params && await timed(timings, "filter", () => allowedDocs(db, index, params));
    if (allowed?.size === 0) return { strategy, reranked: false, results: [], passageIds: [], named: 0, timings };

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
    // Which passage was nearer than the abstract, for each paper that has one.
    let passageOf = new Map<number, string>();
    let passageIds: string[] = [];
    if (vector !== undefined && active !== undefined) {
        const queryVector = vector;
        const { hits: dense, passageIds: ids } = await timed(timings, "vector", () => nearest(db, index, active, queryVector, fullText, params));
        passageIds = ids;
        passageOf = new Map(dense.flatMap(({ doc, passageId }) => (passageId ? [[doc, passageId]] : [])));
        hits = weighted(hits, dense, HYBRID_DENSE_WEIGHT);
        strategy = "hybrid";
    }

    const named = namedPapers(index, query).filter((doc) => !allowed || allowed.has(doc));
    // Only the passages that the reranker reads or the page shows.
    const wanted = [...named, ...hits.slice(0, rerank ? Math.max(RERANK_DEPTH, limit) : limit).map(({ doc }) => doc)]
        .flatMap((doc) => passageOf.get(doc) ?? []);
    const passages = wanted.length === 0 ? undefined : await timed(timings, "passages", () => selectPassages(db, wanted));
    const passageFor = (doc: number) => {
        const id = passageOf.get(doc);
        const passage = id === undefined ? undefined : passages?.get(id);
        return id !== undefined && passage ? { id, ...passage } : undefined;
    };

    let reranked = false;
    if (rerank && hits.length > 0) {
        // Only these can move up. Enough of them to fill the page.
        const candidates = hits.slice(0, Math.max(RERANK_DEPTH, limit));
        try {
            // The text that brought the paper here.
            const texts = candidates.map(({ doc }) => passageFor(doc)?.text ?? index.chunks[doc]?.content ?? "");
            const scores = await timed(timings, "rerank", () => ml.rerank(query, texts));
            hits = sortHits(candidates.map(({ doc }, i) => ({ doc, score: scores[i] ?? 0 })));
            reranked = true;
        } catch (err) {
            onFailure(err, "reranker failed, keeping the first order");
        }
    }

    // Last, so that neither the vectors nor the reranker can push them down.
    hits = promote(hits, named);

    const results = hits.slice(0, limit).flatMap(({ doc, score }) => {
        const chunk = index.chunks[doc];
        if (chunk === undefined) return [];
        const { arxivId, title, authors, publishedDate, categories } = chunk;
        const passage = passageFor(doc);
        return [{ arxivId, title, authors, publishedDate, categories, score, ...(passage && { passage }) }];
    });
    return { strategy, reranked, results, passageIds, named: named.length, timings };
}

/** The nearest papers. A paper is as near as its nearest text: the abstract, or with `fullText` one of its passages. */
async function nearest(
    db: pg.Pool, index: PaperIndex, active: StoredModel, vector: number[], fullText: boolean, filter?: unknown[],
): Promise<{ hits: (Hit & { passageId?: string | undefined })[]; passageIds: string[] }> {
    const params = [...(filter ?? []), toVectorLiteral(vector), HYBRID_DEPTH];
    const rows = await inTransaction(db, async (client) => {
        await client.query(SET_EF_SEARCH_SQL, [String(HYBRID_DEPTH)]);
        if (filter) await client.query(SET_ITERATIVE_SCAN_SQL);
        const run = async (sql: string) =>
            (await client.query<{ chunkId: string; passageId?: string; score: number }>(sql, params)).rows;
        const abstracts = await run(filter ? nearestFilteredSql(active) : nearestSql(active));
        return fullText ? [...abstracts, ...await run(nearestPassagesSql(active, filter !== undefined))] : abstracts;
    });
    const best = new Map<number, { score: number; passageId?: string | undefined }>();
    for (const { chunkId, passageId, score } of rows) {
        // A chunk added after the index was built is found by the next request.
        const doc = index.position.get(chunkId);
        if (doc !== undefined && score > (best.get(doc)?.score ?? -Infinity)) best.set(doc, { score, passageId });
    }
    return {
        hits: sortHits(Array.from(best, ([doc, hit]) => ({ doc, ...hit }))),
        passageIds: rows.flatMap(({ passageId }) => passageId ?? []),
    };
}

/** What to show of these passages, by their id. */
export async function selectPassages(db: pg.Pool, ids: string[]): Promise<Map<string, Passage>> {
    const { rows } = await db.query<Passage & { passageId: string }>(SELECT_PASSAGES_SQL, [ids]);
    return new Map(rows.map(({ passageId, ...passage }) => [passageId, passage]));
}
