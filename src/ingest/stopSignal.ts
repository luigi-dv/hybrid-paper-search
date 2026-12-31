import { logger } from "@/services/logger";

/** Aborts on Ctrl+C or `docker stop`, so a worker can finish its current batch. */
export function stopSignal(): AbortSignal {
    const stop = new AbortController();
    for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.once(signal, () => {
            logger.info(`${signal} received, finishing the current batch`);
            stop.abort();
        });
    }
    return stop.signal;
}
