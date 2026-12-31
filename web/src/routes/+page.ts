import { browser } from "$app/env";

import { type Found, Problem, search, searchPath } from "#lib/api.ts";

import type { PageLoad } from "./$types";

/** The address is the search: it can be shared, reloaded, and gone back to. */
export const load: PageLoad = async ({ url, fetch }): Promise<{ found?: Found; problem?: string }> => {
    // Only in the browser. The page is built once for everyone, before there is any search. And with `npm run dev`
    // a search on the server would be handed over finished, and its time would be wrong.
    const path = browser ? searchPath(url.searchParams) : undefined;
    if (!path) return {};
    try {
        return { found: await search(fetch, path) };
    } catch (err) {
        if (err instanceof Problem) return { problem: err.message };
        throw err;
    }
};
