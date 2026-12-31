import rateLimit from "@fastify/rate-limit";
import type { FastifyPluginAsync, FastifyReply } from "fastify";

import { SUBMISSIONS_PER_MINUTE } from "@/constants";
import { parseArxivId } from "@/helpers";
import type { Queue } from "@/ingest/queue";
import { paperStatus, type PaperStatus, submitPaper } from "@/services/papers/submissions";

const source = { type: "string", minLength: 1, maxLength: 200 } as const;
const input = { type: "object", required: ["source"], properties: { source } } as const;

const refuse = (reply: FastifyReply, code: 400 | 404 | 503, error: string, message: string) =>
    reply.code(code).send({ statusCode: code, error, message });
const notAReference = (reply: FastifyReply) =>
    refuse(reply, 400, "Bad Request", "Not an arXiv link, DOI or id. Example: https://arxiv.org/abs/1706.03762");

/** Without a queue (plain `docker compose up`) papers cannot be added, and everything else works. */
export const papersRoutes = (lookups?: Queue): FastifyPluginAsync => async (app) => {
    await app.register(rateLimit, { global: false });

    // POST /papers {"source": "https://arxiv.org/abs/1706.03762"}
    app.post<{ Body: { source: string } }>(
        "/",
        {
            schema: { body: input },
            config: { rateLimit: { max: SUBMISSIONS_PER_MINUTE, timeWindow: "1 minute" } },
        },
        async (request, reply) => {
            const arxivId = parseArxivId(request.body.source);
            if (arxivId === undefined) return notAReference(reply);

            const unavailable = () =>
                refuse(reply, 503, "Service Unavailable", "Papers cannot be added right now. Search still works.");
            if (lookups === undefined) return unavailable();

            let queueFailed = false;
            let status: PaperStatus;
            try {
                status = await submitPaper(app.db, arxivId, async (id) => {
                    try {
                        await lookups.send([id]);
                    } catch (err) {
                        queueFailed = true;
                        throw err;
                    }
                });
            } catch (err) {
                if (!queueFailed) throw err;
                request.log.error(err, "could not queue a paper");
                return unavailable();
            }
            return reply.code(status === "queued" ? 202 : 200).send({ arxivId, status });
        },
    );

    // GET /papers/status?source=1706.03762
    app.get<{ Querystring: { source: string } }>("/status", { schema: { querystring: input } }, async (request, reply) => {
        const arxivId = parseArxivId(request.query.source);
        if (arxivId === undefined) return notAReference(reply);
        const status = await paperStatus(app.db, arxivId);
        if (status === undefined) return refuse(reply, 404, "Not Found", "Nobody has added this paper yet.");
        return { arxivId, status };
    });
};
