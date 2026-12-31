import { building } from "$app/env";

import { type Found, Problem, search, searchPath } from "#lib/api.ts";

import type { PageLoad } from "./$types";

/** The address is the search: it can be shared, reloaded, and gone back to. */
export const load: PageLoad = async ({ url, fetch }): Promise<{ found?: Found; problem?: string }> => {
    // The page is built once for everyone, before there is any search.
    const path = building ? undefined : searchPath(url.searchParams);
    if (!path) return {};
    try {
        return { found: await search(fetch, path) };
    } catch (err) {
        if (err instanceof Problem) return { problem: err.message };
        throw err;
    }
};
