import { setTimeout as sleep } from "node:timers/promises";

import type { FastifyBaseLogger } from "fastify";

import type { Queue, QueueMessage } from "./queue";

export interface Consumer<T> {
    queue: Queue;
    /** Reads one message. Throws when it makes no sense. */
    parse: (body: string) => T;
    /** Does the work, all or none, and safe to repeat. What it returns is logged. */
    process: (items: T[]) => Promise<object>;
    /** Names an item in the log. */
    nameOf: (item: T) => string;
    /** True when the error means that a service is down, and not that an item is bad. */
    isOutage: (err: unknown) => boolean;
    /** True when every service the worker needs answers. */
    ready: () => Promise<boolean>;
    log: FastifyBaseLogger;
    /** How long to wait before asking again whether a service is back. */
    pauseMs: number;
}

/**
 * Reads the queue until `signal` aborts, and finishes the batch it is working on.
 *
 * A message is deleted only after its work is done. When anything goes wrong before that, SQS
 * delivers it again, and after 5 tries moves it to the dead-letter queue.
 */
export async function consume<T>(consumer: Consumer<T>, signal: AbortSignal): Promise<void> {
    const { queue, ready, log, pauseMs } = consumer;
    const pause = () => sleep(pauseMs, undefined, { signal }).catch(() => {});

    while (!signal.aborted) {
        try {
            // Taking messages uses up one of their tries, so none are taken during an outage.
            // Otherwise a long outage would move good messages to the dead-letter queue.
            if (!(await ready())) {
                log.warn("a service is down, not reading the queue");
                await pause();
                continue;
            }
            const messages = await queue.receive(signal);
            if (messages.length > 0) await handle(messages, consumer);
        } catch (err) {
            if (signal.aborted) break;
            log.error(err, "work paused");
            await pause();
        }
    }
}

async function handle<T>(messages: QueueMessage[], { queue, parse, process, nameOf, isOutage, log }: Consumer<T>): Promise<void> {
    const start = performance.now();
    const good: { message: QueueMessage; item: T }[] = [];
    for (const message of messages) {
        try {
            good.push({ message, item: parse(message.body) });
        } catch (err) {
            log.error({ err, tries: message.tries }, "unreadable message");
        }
    }
    if (good.length === 0) return;

    const run = async (batch: typeof good) => {
        const result = await process(batch.map(({ item }) => item));
        await queue.remove(batch.map(({ message }) => message));
        const ms = Math.round(performance.now() - start);
        log.info({ messages: batch.length, ...result, ms }, "batch done");
    };
    const failed = ({ message, item }: (typeof good)[number], err: unknown) =>
        log.error({ err, item: nameOf(item), tries: message.tries }, "message failed");
    try {
        await run(good);
    } catch (err) {
        if (isOutage(err)) throw err;
        const [first, ...others] = good;
        if (first && others.length === 0) return failed(first, err);
        // One bad item must not hold back the other nine, so try them one by one.
        for (const one of good) {
            await run([one]).catch((e) => {
                if (isOutage(e)) throw e;
                failed(one, e);
            });
        }
    }
}
