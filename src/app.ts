import Fastify, { type FastifyInstance } from "fastify";

import { PROXY_HOPS } from "@/constants";
import { requestIdFrom, runWithRequestId } from "@/helpers";
import { createSqsQueue, impatientClient } from "@/ingest/queue";
import { activityPlugin } from "@/plugins/activity";
import { databasePlugin } from "@/plugins/database";
import { enginePlugin } from "@/plugins/engine";
import { errorsPlugin } from "@/plugins/errors";
import { chatRoutes } from "@/routes/chat";
import { healthRoutes } from "@/routes/health";
import { papersRoutes } from "@/routes/papers";
import { partsRoutes } from "@/routes/parts";
import { searchRoutes } from "@/routes/search";
import { sentencesRoutes } from "@/routes/sentences";
import { suggestRoutes } from "@/routes/suggest";
import { logger, RequestLog } from "@/services/logger";

const lookupsQueue = () =>
    process.env.LOOKUPS_QUEUE_URL ? createSqsQueue(process.env.LOOKUPS_QUEUE_URL, impatientClient()) : undefined;

/**
 * Builds the server without starting it. Nothing in this file runs on import,
 * so a test can build the app and send requests with `app.inject()`.
 */
export async function buildServer(log = logger, lookups = lookupsQueue(), proxyHops = PROXY_HOPS): Promise<FastifyInstance> {
    const app: FastifyInstance = Fastify({
        loggerInstance: log,
        logController: new RequestLog(),
        // Makes request.ip the user's address and not the load balancer's.
        trustProxy: (_address: string, hop: number) => hop < proxyHops,
        genReqId: (req) => requestIdFrom(req.headers["x-request-id"]),
    });

    // The client gets the id back, so a bug report can name the exact log lines.
    app.addHook("onRequest", (request, reply, done) => {
        reply.header("x-request-id", request.id);
        runWithRequestId(request.id, done);
    });

    await app.register(errorsPlugin);
    await app.register(activityPlugin);
    await app.register(databasePlugin);
    await app.register(enginePlugin);

    await app.register(healthRoutes, { prefix: "/health" });
    await app.register(partsRoutes(lookups !== undefined), { prefix: "/health" });
    await app.register(searchRoutes, { prefix: "/search" });
    await app.register(sentencesRoutes, { prefix: "/search" });
    await app.register(suggestRoutes, { prefix: "/suggest" });
    await app.register(chatRoutes(), { prefix: "/chat" });
    await app.register(papersRoutes(lookups), { prefix: "/papers" });

    return app;
}
