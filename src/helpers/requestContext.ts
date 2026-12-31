import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

// Follows a request through every await, so the id does not have to be a
// parameter of every function between the route and the HTTP call.
const store = new AsyncLocalStorage<string>();

export const runWithRequestId = (id: string, next: () => void): void => store.run(id, next);

export const currentRequestId = (): string | undefined => store.getStore();

/** Keeps an id sent by the caller when it is safe to log. Otherwise makes a new one. */
export function requestIdFrom(header: string | string[] | undefined): string {
    return typeof header === "string" && /^[\w-]{1,64}$/.test(header) ? header : randomUUID();
}
