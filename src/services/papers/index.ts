import { setTimeout as sleep } from "node:timers/promises";

import { ARXIV_API_URL, ARXIV_DELAY_MS, ARXIV_SEARCH_QUERY, ARXIV_TIMEOUT_MS, parser } from "@/constants";
import { collapseWhitespace, isUnreachable } from "@/helpers";
import { logger } from "@/services/logger";
import type { Paper, RawEntry } from "@/types";

/** Fetches `pages` pages of `pageSize` papers, newest first. */
export async function fetchPapers(pages = 3, pageSize = 100): Promise<Paper[]> {
    const papers: Paper[] = [];

    for (let page = 0; page < pages; page++) {
        const batch = await fetchPage(page * pageSize, pageSize);
        logger.info({ page: page + 1, pages, papers: batch.length }, "read a page from arXiv");
        papers.push(...batch);
    }

    return papers;
}

/** Fetches these papers. The ones that arXiv does not have are missing from the answer. */
export async function fetchPapersById(arxivIds: string[]): Promise<Paper[]> {
    const wanted = new Set(arxivIds);
    const papers = await query({ id_list: arxivIds.join(","), max_results: String(arxivIds.length) });
    return papers.filter((paper) => wanted.has(paper.arxivId));
}

/** Fetches one page of results, starting at result number `start`. */
export function fetchPage(start: number, maxResults: number): Promise<Paper[]> {
    return query({
        search_query: ARXIV_SEARCH_QUERY,
        start: String(start),
        max_results: String(maxResults),
        sortBy: "submittedDate",
        sortOrder: "descending",
    });
}

/** arXiv answered, but not with papers. */
export class ArxivError extends Error {
    constructor(readonly status: number) {
        super(`arXiv answered ${status} without a result`);
    }
}

/** True when asking again later can help. */
export function isArxivUnavailable(err: unknown): boolean {
    // 200 without a result is how arXiv sometimes says "too many requests".
    if (err instanceof ArxivError) return err.status === 200 || err.status === 429 || err.status >= 500;
    return isUnreachable(err);
}

let nextTurn = 0;

/** One request to any arXiv service, after waiting for our turn: the limit counts them together. */
export async function askArxiv(url: string, params: Record<string, string>, timeoutMs: number): Promise<Response> {
    const wait = nextTurn - Date.now();
    nextTurn = Math.max(Date.now(), nextTurn) + ARXIV_DELAY_MS;
    if (wait > 0) await sleep(wait);

    return fetch(`${url}?${new URLSearchParams(params)}`, {
        headers: { "user-agent": "hps-loader/0.1" },
        signal: AbortSignal.timeout(timeoutMs),
    });
}

async function query(params: Record<string, string>): Promise<Paper[]> {
    const res = await askArxiv(ARXIV_API_URL, params, ARXIV_TIMEOUT_MS);
    const { feed } = res.ok ? parser.parse(await res.text()) : {};
    // Without this check an error page would look like "none of these papers exist".
    if (!feed) throw new ArxivError(res.status);
    const entries: RawEntry[] = feed.entry ?? [];
    return entries.map(toPaper);
}

/** Converts one parsed arXiv entry into our own Paper shape. */
export function toPaper(entry: RawEntry): Paper {
    return {
        // "http://arxiv.org/abs/2511.01234v2" -> "2511.01234"
        arxivId: entry.id.replace(/^https?:\/\/arxiv\.org\/abs\//, "").replace(/v\d+$/, ""),
        title: collapseWhitespace(entry.title),
        abstract: collapseWhitespace(entry.summary),
        authors: (entry.author ?? []).map((a) => collapseWhitespace(String(a.name))),
        // "2026-11-20T18:01:02Z" -> "2026-11-20"
        publishedDate: entry.published.slice(0, 10),
        categories: [...new Set([entry["arxiv:primary_category"], ...(entry.category ?? [])]
            .flatMap((category) => category?.term ?? []))],
        updatedDate: entry.updated?.slice(0, 10) ?? null,
        // String(): the parser turns a value that looks like a number into one.
        doi: entry["arxiv:doi"] === undefined ? null : String(entry["arxiv:doi"]).trim(),
        journalRef: entry["arxiv:journal_ref"] === undefined ? null
            : collapseWhitespace(String(entry["arxiv:journal_ref"])),
    };
}
