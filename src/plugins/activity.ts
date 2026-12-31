import { isIP } from "node:net";

import fp from "fastify-plugin";

/** Totals since the start. Whoever reads them twice knows what happened in between. */
export interface Activity {
    startedAt: string;
    memoryMb: number;
    /** Per route: requests that run now, that finished, that failed (5xx), and the time of all finished ones together. */
    routes: Record<string, { active: number; finished: number; failed: number; ms: number }>;
    /** Per stage of a search, such as "embed": how often it ran, and for how long together. */
    stages: Record<string, { finished: number; ms: number }>;
}

/**
 * Counts what the API does, for the monitor. Only numbers in memory: no search text, no address, no database.
 * `GET /activity` answers only programs on the same machine, so it stays closed behind a load balancer.
 */
export const activityPlugin = fp(async (app) => {
    const startedAt = new Date().toISOString();
    const routes: Activity["routes"] = {};
    const stages: Activity["stages"] = {};

    app.addHook("onRequest", (request, reply, done) => {
        const route = request.routeOptions.url?.replace(/(.)\/$/, "$1");
        if (route !== undefined && route !== "/activity" && !route.startsWith("/health")) {
            const count = (routes[route] ??= { active: 0, finished: 0, failed: 0, ms: 0 });
            const start = performance.now();
            count.active++;
            // "close" also comes when the user leaves in the middle of an answer.
            reply.raw.once("close", () => {
                count.active--;
                count.finished++;
                if (reply.statusCode >= 500) count.failed++;
                count.ms += performance.now() - start;
                for (const [, name, ms] of String(reply.getHeader("server-timing") ?? "").matchAll(/(\w+);dur=([\d.]+)/g)) {
                    const stage = (stages[name!] ??= { finished: 0, ms: 0 });
                    stage.finished++;
                    stage.ms += Number(ms);
                }
            });
        }
        done();
    });

    app.get("/activity", async (request, reply) => {
        // The address of the connection itself. Headers can claim anything.
        if (!isThisMachine(request.raw.socket.remoteAddress)) return reply.callNotFound();
        const activity: Activity = { startedAt, memoryMb: Math.round(process.memoryUsage.rss() / 1e6), routes, stages };
        return reply.header("cache-control", "no-store").send(activity);
    });
});

export function isThisMachine(address = ""): boolean {
    const ip = address.replace(/^::ffff:/, "");
    return ip === "::1" || (isIP(ip) === 4 && ip.startsWith("127."));
}
