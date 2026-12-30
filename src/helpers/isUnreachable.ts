/** True when `fetch` got no answer: no connection, or our own time limit. */
export const isUnreachable = (err: unknown): boolean =>
    err instanceof Error && (err.name === "TimeoutError" || err.message === "fetch failed");
