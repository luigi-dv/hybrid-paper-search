import { building } from "$app/env";

import { type Parts, parts, Problem } from "#lib/api.ts";

import type { PageLoad } from "./$types";

export const load: PageLoad = async ({ fetch, depends }): Promise<{ parts?: Parts; problem?: string }> => {
    depends("app:status");
    // What works is asked when somebody looks, not when the page is built.
    if (building) return {};
    try {
        return { parts: await parts(fetch) };
    } catch (err) {
        if (err instanceof Problem) return { problem: err.message };
        throw err;
    }
};
