import type { FastifyPluginAsync } from "fastify";

import type pg from "pg";

import { HEALTH_TIMEOUT_MS, ML_URL } from "@/constants";
import { activeModel, checkModel } from "@/services/embedding/models";

/** Registered in app.ts under the prefix /health. */
export const healthRoutes: FastifyPluginAsync = async (app) => {
    // The process answers. Checks nothing else: restarting the API does not
    // repair a database, so a database failure must not cause a restart.
    app.get("/live", async () => ({ status: "ok" }));

    // This instance can serve searches. A load balancer sends traffic only on 200.
    // Without the ML service search still answers with BM25, so that is "degraded".
    app.get("/ready", async (request, reply) => {
        const [database, ml] = await Promise.all([
            passes(app.db.query("SELECT 1"), (err) => request.log.error(err, "database check failed")),
            passes(checkMl(app.db), (err) => request.log.warn(err, "ML service check failed")),
        ]);
        const status = !database ? "unavailable" : ml ? "ok" : "degraded";
        return reply.code(database ? 200 : 503).send({
            status,
            checks: { database: database ? "ok" : "failed", ml: ml ? "ok" : "failed" },
        });
    });
};

/** Throws when the ML service is down, or when its vectors do not fit the stored ones. */
export async function checkMl(db: Pick<pg.Pool, "query">): Promise<void> {
    const res = await fetch(`${ML_URL}/health/ready`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    if (!res.ok) {
        await res.body?.cancel();
        throw new Error(`ML service answered ${res.status}`);
    }
    const { model } = (await res.json()) as { model: string };
    checkModel(model, await activeModel(db));
}

/** True when `check` succeeds within the time limit. */
async function passes(check: Promise<unknown>, onFailure: (err: unknown) => void): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("health check timed out")), HEALTH_TIMEOUT_MS);
    });
    try {
        await Promise.race([check, limit]);
        return true;
    } catch (err) {
        onFailure(err);
        return false;
    } finally {
        clearTimeout(timer);
    }
}
