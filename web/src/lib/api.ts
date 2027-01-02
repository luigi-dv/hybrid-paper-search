/** Everything the page asks the API. The answers are shown as they come: nothing is filled in here. */

export interface Paper {
    arxivId: string;
    title: string;
    authors: string[];
    /** ISO date */
    publishedDate: string;
    categories: string[];
    /** The part of the full text that fits the search better than the abstract. */
    passage?: Passage;
}

/** "Results > Ablation" -> "Section 4.2: Ablation" */
export const placeOf = ({ label, heading }: Passage): string =>
    [label, heading.split(" > ").at(-1)].filter(Boolean).join(": ") || "Full text";

export interface Passage {
    /** Only in search results. */
    id?: string;
    label: string | null;
    heading: string;
    text: string;
    url: string;
    license: string;
}

/**
 * "bm25" means that only words were compared, because the embedding model did not answer.
 * "newest" is a search with filters and no words: nothing was compared.
 */
export type Strategy = "hybrid" | "bm25" | "newest";

export interface Found {
    papers: Paper[];
    strategy: Strategy;
    reranked: boolean;
    /** Milliseconds per stage, measured by the API. */
    stages: Record<string, number>;
    /** Milliseconds from asking to having the answer, measured here. */
    ms: number;
}

export interface Parts {
    papers: number | null;
    database: { works: boolean };
    embedding: { works: boolean; model: string | null };
    chat: { works: boolean; model: string };
    adding: { works: boolean };
}

/** A problem in words for the person who reads it. */
export class Problem extends Error {}

const NO_ANSWER = "The server does not answer. Check that it is running, then try again.";
const TOO_MANY = "Too many requests in a short time. Wait a minute, then try again.";
const BAD_YEAR = "Use years from 1900 to 2100.";
const WAIT_MS = 20_000;

export type Fetch = typeof globalThis.fetch;

/** Throws a `Problem` for every answer that is not a success. */
export async function call(fetch: Fetch, path: string, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
        res = await fetch(path, { signal: AbortSignal.timeout(WAIT_MS), ...init });
    } catch (err) {
        if (init.signal?.aborted) throw err;
        throw new Problem(NO_ANSWER);
    }
    if (res.ok) return res;
    if (res.status === 429) throw new Problem(TOO_MANY);
    // The API explains its errors. A proxy in front of it does not.
    const { message } = (await res.json().catch(() => ({}))) as { message?: string };
    // Its message about a year is written for programs: "querystring/yearFrom must be >= 1900".
    if (/^(querystring|body)\/year/.test(message ?? "")) throw new Problem(BAD_YEAR);
    throw new Problem(message ?? NO_ANSWER);
}

export const postJson = (body: object): RequestInit => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
});

/** Reads the `Server-Timing` header: "bm25;dur=1.2, embed;dur=24". */
export function readTimings(header: string | null): Record<string, number> {
    return Object.fromEntries([...(header ?? "").matchAll(/([\w-]+);dur=([\d.]+)/g)].map(([, name, ms]) => [name, Number(ms)]));
}

/** What a search address can hold. The names are those of the API. */
export const FILTERS = ["category", "author", "authorName", "yearFrom", "yearTo", "rerank"] as const;

/** The API address for the search in a page address. Undefined when there is nothing to search. */
export function searchPath(params: URLSearchParams): string | undefined {
    const q = params.get("q")?.trim();
    const wanted = new URLSearchParams(q ? { q } : {});
    for (const name of [...FILTERS, "limit"]) {
        const value = params.get(name)?.trim();
        if (value) wanted.set(name, value);
    }
    // Reranking or a number of results alone is nothing to search for.
    return FILTERS.some((name) => name !== "rerank" && wanted.has(name)) || q ? `/search?${wanted}` : undefined;
}

export async function search(fetch: Fetch, path: string): Promise<Found> {
    const start = performance.now();
    const res = await call(fetch, path);
    const { results, strategy, reranked } = (await res.json()) as { results: Paper[]; strategy: Strategy; reranked: boolean };
    return {
        papers: results, strategy, reranked,
        stages: readTimings(res.headers.get("server-timing")),
        ms: performance.now() - start,
    };
}

export const parts = async (fetch: Fetch): Promise<Parts> => (await call(fetch, "/health/parts")).json();

/** Where a sentence starts and ends in the text of its passage. */
export interface Span { start: number; end: number }

/** The sentence closest to the search in each passage of these papers, by the id of the passage. */
export async function closestSentences(fetch: Fetch, q: string, papers: Paper[], signal?: AbortSignal): Promise<Map<string, Span>> {
    const passages = papers.flatMap(({ passage }) => passage?.id ?? []);
    if (!q || passages.length === 0) return new Map();
    const res = await call(fetch, "/search/sentences", { ...postJson({ q, passages }), ...(signal && { signal }) });
    const { sentences } = (await res.json()) as { sentences: (Span & { passage: string })[] };
    return new Map(sentences.map(({ passage, start, end }) => [passage, { start, end }]));
}
