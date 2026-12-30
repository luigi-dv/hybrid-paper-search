import type { FastifyError } from "fastify";
import fp from "fastify-plugin";

import { isDatabaseUnavailable } from "@/helpers";

/**
 * Decides what a client sees when a route throws. A 4xx explains what is wrong
 * with the request. Anything else says nothing about our internals: the details
 * are in the log, under the x-request-id of the response.
 */
export const errorsPlugin = fp(async (app) => {
    app.setErrorHandler<FastifyError>((err, request, reply) => {
        if (err.statusCode !== undefined && err.statusCode < 500) return reply.send(err);

        request.log.error(err, "request error");
        if (isDatabaseUnavailable(err)) {
            return reply.code(503).header("retry-after", "5").send({
                statusCode: 503,
                error: "Service Unavailable",
                message: "Search is temporarily unavailable. Try again in a moment.",
            });
        }
        return reply.code(500).send({
            statusCode: 500,
            error: "Internal Server Error",
            message: "Something went wrong.",
        });
    });
});
