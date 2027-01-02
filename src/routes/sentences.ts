import type { FastifyPluginAsync } from "fastify";

import { MAX_QUERY_LENGTH } from "@/constants";
import { isDatabaseUnavailable } from "@/helpers";
import { selectPassages } from "@/search/hybrid";
import { closestSentences } from "@/search/sentences";

interface SentencesBody { q: string; passages: string[] }

const schema = {
    body: {
        type: "object",
        required: ["q", "passages"],
        properties: {
            q: { type: "string", minLength: 1, maxLength: MAX_QUERY_LENGTH },
            // As many as a search can return.
            passages: { type: "array", minItems: 1, maxItems: 50, items: { type: "string", pattern: "^[0-9]{1,18}$" } },
        },
    },
    response: {
        200: {
            type: "object",
            properties: {
                sentences: {
                    type: "array",
                    items: { type: "object", properties: { passage: { type: "string" }, start: { type: "integer" }, end: { type: "integer" } } },
                },
            },
        },
    },
} as const;

/**
 * The sentence closest to a search, in each passage that the search returned. A request of its own, so that results never wait
 * for it. It takes ids and not texts, so the model reads only what is stored.
 */
export const sentencesRoutes: FastifyPluginAsync = async (app) => {
    // POST /search/sentences {"q": "...", "passages": ["12", "40"]}
    // 50 ids and the longest search text fit in 8 kB.
    app.post<{ Body: SentencesBody }>("/sentences", { schema, bodyLimit: 8192 }, async (request, reply) => {
        const { q, passages } = request.body;
        const start = performance.now();
        try {
            const texts = Array.from(await selectPassages(app.db, passages), ([id, { text }]) => ({ id, text }));
            const found = await closestSentences(app.engine.ml, q, texts);
            request.log.info({ passages: texts.length, sentences: found.length, ms: Math.round(performance.now() - start) }, "sentences found");
            return { sentences: found.map(({ of, start, end }) => ({ passage: of.id, start, end })) };
        } catch (err) {
            if (isDatabaseUnavailable(err)) throw err;
            request.log.error(err, "no sentences");
            return reply.code(503).send({
                statusCode: 503, error: "Service Unavailable", message: "The closest sentences are not available. Search still works.",
            });
        }
    });
};
