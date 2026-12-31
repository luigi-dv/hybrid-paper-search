import pino, { type DestinationStream } from "pino";
import { type FastifyBaseLogger, type FastifyReply, type FastifyRequest, LogController } from "fastify";

import { LOG_LEVEL, SERVICE_NAME } from "@/constants";
import { currentRequestId } from "@/helpers";

/** Anything outside a request logs with this. Inside a route, use `request.log`. */
export const logger = createLogger();

/**
 * One JSON object per line on stdout, which is what Docker and CloudWatch collect.
 * A test passes its own destination to read the lines.
 */
export function createLogger(destination?: DestinationStream): FastifyBaseLogger {
    const options: pino.LoggerOptions = {
        level: LOG_LEVEL,
        base: { service: SERVICE_NAME },
        timestamp: pino.stdTimeFunctions.isoTime,
        formatters: { level: (level) => ({ level }) },
        // The querystring holds what the user searched for, so it is never logged.
        serializers: {
            req: (req: { method: string; url: string }) => ({ method: req.method, path: pathOf(req.url) }),
        },
    };
    return destination ? pino(options, destination) : pino(options);
}

/** One line per request instead of Fastify's two, and none for a health check or the monitor when all is well. */
export class RequestLog extends LogController {
    constructor() {
        super({ requestIdLogLabel: "requestId" });
    }

    override incomingRequest(): void {}

    override requestCompleted(err: Error | null | undefined, request: FastifyRequest, reply: FastifyReply): void {
        const path = pathOf(request.url);
        if (!err && reply.statusCode < 500 && (path.startsWith("/health") || path === "/activity")) return;

        const line = {
            method: request.method,
            path,
            status: reply.statusCode,
            ms: Math.round(reply.elapsedTime * 10) / 10,
        };
        if (err) reply.log.error({ ...line, err }, "request failed");
        else reply.log.info(line, "request completed");
    }

    // The default message contains the full URL. `requestCompleted` already logs the 404.
    override routeNotFound(): void {}
}

/** Headers that carry the current request id to another service. */
export function traceHeaders(): Record<string, string> {
    const id = currentRequestId();
    return id === undefined ? {} : { "x-request-id": id };
}

function pathOf(url: string): string {
    return url.split("?", 1)[0] ?? "";
}
