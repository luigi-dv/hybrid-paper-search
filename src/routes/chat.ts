import { Readable } from "node:stream";

import rateLimit from "@fastify/rate-limit";
import type { FastifyPluginAsync } from "fastify";

import { answer, type ChatEvent } from "@/chat/answer";
import { findPapers } from "@/chat/find";
import { CHATS_PER_MINUTE, MAX_QUERY_LENGTH, ML_BREAKER_COOLDOWN_MS, ML_BREAKER_FAILURES } from "@/constants";
import { CircuitBreaker, serverTiming } from "@/helpers";
import { type ChatModel, createOllamaModel } from "@/services/chat";

const body = {
    type: "object",
    required: ["question"],
    properties: { question: { type: "string", minLength: 1, maxLength: MAX_QUERY_LENGTH, pattern: "\\S" } },
} as const;

/** What the user waited for, in milliseconds from the start. `firstWordMs` is missing when nothing was written. */
interface Measured { model: string; searchMs: number; firstWordMs?: number | undefined; ms: number }

/** One server-sent event. JSON has no line breaks, so the data is always one line. */
const toEvent = ({ type, ...data }: ChatEvent & Partial<Measured>): string => `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;

export const chatRoutes = (model: ChatModel = createOllamaModel()): FastifyPluginAsync => async (app) => {
    await app.register(rateLimit, { global: false });
    const breaker = new CircuitBreaker({ failures: ML_BREAKER_FAILURES, cooldownMs: ML_BREAKER_COOLDOWN_MS });

    // POST /chat {"question": "..."}. Answers with the events sources, text (many) and done.
    app.post<{ Body: { question: string } }>(
        "/",
        { schema: { body }, config: { rateLimit: { max: CHATS_PER_MINUTE, timeWindow: "1 minute" } } },
        async (request, reply) => {
            const { question } = request.body;
            const start = performance.now();
            const ms = () => Math.round(performance.now() - start);
            // Before the stream starts, so that a database outage is still a normal 503.
            const found = await findPapers(app.db, app.engine, question, (err, message) => request.log.error(err, message));
            const searchMs = ms();

            // When the user closes the page, the model stops too.
            const left = new AbortController();
            reply.raw.once("close", () => left.abort());

            const events = async function* () {
                let firstWordMs: number | undefined;
                let status = "left";
                try {
                    for await (const event of answer(question, found, {
                        model, breaker, signal: left.signal, onFailure: (err) => request.log.error(err, "chat model failed"),
                    })) {
                        if (event.type === "text") firstWordMs ??= ms();
                        if (event.type === "done") status = event.status;
                        yield toEvent(event.type === "done" ? { ...event, model: model.name, searchMs, firstWordMs, ms: ms() } : event);
                    }
                } finally {
                    // Never the question or the answer: they are private.
                    request.log.info({ status, model: model.name, sources: found.results.length, searchMs, firstWordMs, ms: ms() }, "chat completed");
                }
            };
            return reply
                .type("text/event-stream; charset=utf-8")
                .header("cache-control", "no-store")
                .header("server-timing", serverTiming(found.timings))
                .header("x-accel-buffering", "no") // proxies must not collect the words first
                .send(Readable.from(events()));
        },
    );
};
