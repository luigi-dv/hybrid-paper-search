import type { FastifyPluginAsync } from "fastify";

import { MAX_QUERY_LENGTH, SEARCH_KEYWORD_SQL, searchVectorSql } from "@/constants";
import { isDatabaseUnavailable, serverTiming, timed, toVectorLiteral } from "@/helpers";
import type { SearchFilters } from "@/search/filters";
import { hybridSearch } from "@/search/hybrid";
import { newestPapers } from "@/search/newest";
import { activeModel, checkModel, type StoredModel } from "@/services/embedding/models";
import type { SearchResult } from "@/types";

/** The querystring after Fastify has validated it and applied the default. */
interface SearchQuery {
    q: string;
    limit: number;
}

// Shared by both routes. Fastify checks it before the handler runs: a request
// that does not match gets a 400, and "10" in the URL becomes the number 10.
const querystringSchema = {
    type: "object",
    required: ["q"],
    properties: {
        q: { type: "string", minLength: 1, maxLength: MAX_QUERY_LENGTH },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 10 },
    },
} as const;

const resultSchema = {
    type: "object",
    required: ["arxivId", "title", "score"],
    properties: {
        arxivId: { type: "string" },
        title: { type: "string" },
        score: { type: "number" },
    },
} as const;

// Fastify serialises faster with a response schema, and it drops every field
// that is not listed here, so a column can never leak by mistake.
const responseSchema = {
    200: {
        type: "object",
        required: ["results"],
        properties: {
            results: {
                type: "array",
                items: resultSchema,
            },
        },
    },
} as const;

const schema = { querystring: querystringSchema, response: responseSchema };

// The hybrid route takes one more parameter and also says how it found the results.
const hybridSchema = {
    querystring: {
        ...querystringSchema,
        required: [], // a filter alone is enough
        properties: {
            ...querystringSchema.properties,
            rerank: { type: "boolean", default: false },
            category: { type: "string", pattern: "^[A-Za-z-]+(\\.[A-Za-z-]+)?$", maxLength: 30 },
            author: { type: "string", pattern: "[\\p{L}\\p{N}]", maxLength: 100 },
            authorName: { type: "string", pattern: "[\\p{L}\\p{N}]", maxLength: 200 },
            yearFrom: { type: "integer", minimum: 1900, maximum: 2100 },
            yearTo: { type: "integer", minimum: 1900, maximum: 2100 },
        },
    },
    response: {
        200: {
            type: "object",
            required: ["strategy", "reranked", "results"],
            properties: {
                strategy: { type: "string", enum: ["hybrid", "bm25", "newest"] },
                reranked: { type: "boolean" },
                results: {
                    type: "array",
                    items: {
                        ...resultSchema,
                        properties: {
                            ...resultSchema.properties,
                            authors: { type: "array", items: { type: "string" } },
                            publishedDate: { type: "string" },
                            categories: { type: "array", items: { type: "string" } },
                            passage: {
                                type: "object",
                                properties: {
                                    label: { type: ["string", "null"] },
                                    heading: { type: "string" },
                                    text: { type: "string" },
                                    url: { type: "string" },
                                    license: { type: "string" },
                                },
                            },
                        },
                    },
                },
            },
        },
    },
} as const;

/**
 * Search routes, registered in app.ts under the prefix /search.
 * Inside this function `app.db` is the pg pool, `app.engine` the index and the ML service, and `request.log` the logger.
 */
export const searchRoutes: FastifyPluginAsync = async (app) => {
    const { index: paperIndex, ml } = app.engine;

    // GET /search?q=...&limit=10&rerank=true&category=cs.IR&authorName=...&yearFrom=2020&yearTo=2026
    app.get<{ Querystring: Partial<Pick<SearchQuery, "q">> & Pick<SearchQuery, "limit"> & SearchFilters & { rerank: boolean } }>(
        "/",
        { schema: hybridSchema },
        async (request, reply) => {
            const { q, limit, rerank, ...filters } = request.query;
            const indexTiming: Record<string, number> = {};
            const index = await timed(indexTiming, "index", paperIndex);
            const found = q === undefined
                ? await newestPapers(app.db, index, filters, limit)
                : await hybridSearch(app.db, index, ml, q, {
                    limit,
                    rerank,
                    filters,
                    fullText: true,
                    onFailure: (err, message) => request.log.error(err, message),
                });
            if (found === undefined) {
                return reply.code(400).send({ statusCode: 400, error: "Bad Request", message: "Search for some words, or give a filter." });
            }
            const { strategy, reranked, results, timings } = found;
            const stagesMs = { ...indexTiming, ...timings };
            reply.header("server-timing", serverTiming(stagesMs));
            request.log.info(
                {
                    strategy,
                    rerankRequested: rerank,
                    reranked,
                    results: results.length,
                    // Which filters, not their values: an author's name is part of the search text.
                    filters: Object.keys(filters),
                    named: "named" in found ? found.named : 0,
                    stagesMs,
                },
                "search completed",
            );
            return { strategy, reranked, results };
        },
    );

    // GET /search/keyword?q=...&limit=10
    app.get<{ Querystring: SearchQuery }>("/keyword", { schema }, async (request) => {
        const { q, limit } = request.query;

        const { rows } = await app.db.query<SearchResult>(SEARCH_KEYWORD_SQL, [q, limit]);
        return { results: rows };
    });

    // GET /search/vector?q=...&limit=10
    app.get<{ Querystring: SearchQuery }>("/vector", { schema }, async (request, reply) => {
        const { q, limit } = request.query;

        // The ML service is a dependency that can be down or slow. The request
        // itself is fine, so the answer is 503 and not 500. Keyword search
        // does not call the ML service and keeps working.
        let vector: number[] | undefined;
        let active: StoredModel | undefined;
        try {
            active = await activeModel(app.db);
            const embedded = await ml.embedQuery(q);
            checkModel(embedded.model, active);
            vector = embedded.vector;
        } catch (err) {
            request.log.error(err, "no usable query vector");
            if (isDatabaseUnavailable(err)) throw err;
        }
        if (vector === undefined) {
            return reply.code(503).send({
                statusCode: 503,
                error: "Service Unavailable",
                message: "The embedding service is not available. Keyword search still works.",
            });
        }

        if (active === undefined) return { results: [] }; // no paper is stored yet

        const { rows } = await app.db.query<SearchResult>(searchVectorSql(active), [
            toVectorLiteral(vector),
            limit,
        ]);
        return { results: rows };
    });
};
