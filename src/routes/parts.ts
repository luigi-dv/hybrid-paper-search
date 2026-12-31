import type { FastifyPluginAsync } from "fastify";

import { COUNT_DOCUMENTS_SQL, HEALTH_TIMEOUT_MS } from "@/constants";
import { type ChatModel, createOllamaModel } from "@/services/chat";
import { activeModel } from "@/services/embedding/models";

import { checkMl } from "./health";

/** Registered in app.ts under the prefix /health. `adding` is true when there is a queue for new papers. */
export const partsRoutes = (adding: boolean, model: ChatModel = createOllamaModel()): FastifyPluginAsync => async (app) => {
    // For people: what is working right now, and with which models. Every call asks each part again.
    // Always 200, because the load balancer uses /health/ready.
    app.get("/parts", async (request, reply) => {
        const works = (part: string, check: Promise<unknown>) =>
            check.then(() => true, (err: unknown) => {
                request.log.warn(err, `${part} check failed`);
                return false;
            });
        const stored = Promise.all([app.db.query<{ papers: number }>(COUNT_DOCUMENTS_SQL), activeModel(app.db)]);
        const [database, embedding, chat] = await Promise.all([
            works("database", stored),
            works("ML service", checkMl(app.db)),
            works("chat model", model.check(AbortSignal.timeout(HEALTH_TIMEOUT_MS))),
        ]);
        const [count, active] = database ? await stored : [];
        return reply.header("cache-control", "no-store").send({
            papers: count?.rows[0]?.papers ?? null,
            database: { works: database },
            embedding: { works: embedding, model: active?.model ?? null },
            chat: { works: chat, model: model.name },
            adding: { works: adding && database },
        });
    });
};
