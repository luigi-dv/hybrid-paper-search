import { ML_URL } from "@/constants";
import { isUnreachable } from "@/helpers";
import { traceHeaders } from "@/services/logger";

/** The ML service answered, but not with a success. */
export class MlStatusError extends Error {
    constructor(readonly status: number) {
        // Only the status: a 422 repeats the input, and the search text must stay out of the log.
        super(`ML service answered ${status}`);
    }
}

/** True when the ML service cannot be reached, hangs, is starting or is busy. False when it refused this input. */
export function isMlUnavailable(err: unknown): boolean {
    if (err instanceof MlStatusError) return err.status === 503 || err.status === 429;
    return isUnreachable(err);
}

/** Sends one JSON request to the ML service. Aborts and throws after `timeoutMs`, when given. */
export async function postMl<T>(path: string, body: object, timeoutMs?: number): Promise<T> {
    const res = await fetch(`${ML_URL}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...traceHeaders() },
        body: JSON.stringify(body),
        signal: timeoutMs === undefined ? null : AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
        await res.body?.cancel();
        throw new MlStatusError(res.status);
    }
    return (await res.json()) as T;
}
