import type { FastifyPluginAsync } from "fastify";

import { suggest } from "@/search/suggest";

interface SuggestQuery { q: string; limit: number }

const querystring = {
    type: "object",
    properties: {
        q: { type: "string", maxLength: 100, default: "" },
        limit: { type: "integer", minimum: 1, maximum: 20, default: 8 },
    },
} as const;

const listOf = (properties: Record<string, { type: string }>) => ({
    querystring,
    response: { 200: { type: "object", properties: { suggestions: { type: "array", items: { type: "object", properties } } } } },
});
const name = { type: "string" }, papers = { type: "integer" };

/** What a tag can be, while somebody types it. Only what is stored, each with its number of papers. */
export const suggestRoutes: FastifyPluginAsync = async (app) => {
    // GET /suggest/authors?q=wei%20ch
    app.get<{ Querystring: SuggestQuery }>("/authors", { schema: listOf({ name, papers }) }, async ({ query: { q, limit } }) =>
        ({ suggestions: suggest((await app.engine.index()).authors, q, limit) }));

    // GET /suggest/categories?q=retrieval, or q=cs.IR
    app.get<{ Querystring: SuggestQuery }>("/categories", { schema: listOf({ id: name, name, papers }) }, async ({ query: { q, limit } }) => {
        const { categories } = await app.engine.index();
        const code = q.trim().toLowerCase();
        const byCode = code === "" ? [] : categories.filter(({ id }) => id.toLowerCase().startsWith(code));
        return { suggestions: [...new Set([...byCode, ...suggest(categories, q, limit)])].slice(0, limit) };
    });
};
