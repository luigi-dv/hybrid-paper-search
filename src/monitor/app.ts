import { readFile } from "node:fs/promises";

import Fastify, { type FastifyInstance } from "fastify";

import { MONITOR_EVERY_MS } from "@/constants";
import { logger } from "@/services/logger";

import { createWatch } from "./describe";
import type { Reading } from "./probes";

/** One page, and the stream that keeps it up to date. Nothing here can change anything. */
export async function buildMonitor(read: () => Promise<Reading>, everyMs = MONITOR_EVERY_MS): Promise<FastifyInstance> {
    const page = await readFile(new URL("./page.html", import.meta.url), "utf8");
    // Open streams never end by themselves, so closing the server ends them.
    const app = Fastify({ forceCloseConnections: true });
    const watch = createWatch(read, everyMs, (err) => logger.error(err, "reading failed"));

    app.get("/", (_request, reply) => reply.type("text/html; charset=utf-8").header("cache-control", "no-store").send(page));

    app.get("/events", (_request, reply) => {
        reply.hijack();
        reply.raw.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store" });
        const leave = watch.join((view) => reply.raw.write(`data: ${JSON.stringify(view)}\n\n`));
        reply.raw.once("close", leave);
    });

    return app;
}
