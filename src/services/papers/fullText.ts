import type pg from "pg";

import {
    ARXIV_PAGE_TIMEOUT_MS, ARXIV_PAGE_URL, DELETE_FULL_TEXT_SQL, INSERT_FULL_TEXT_SQL, INSERT_PARTS_SQL,
} from "@/constants";
import { inTransaction } from "@/helpers";
import type { FullTextResult } from "@/types";

import { ArxivError, askArxiv } from ".";
import { isOpenName } from "./licenses";
import { readFullText } from "./readFullText";

/** Downloads the newest web version of a paper. The text is only returned when the page itself shows an open license. */
export async function fetchFullText(arxivId: string): Promise<FullTextResult> {
    const res = await askArxiv(`${ARXIV_PAGE_URL}/${arxivId}`, {}, ARXIV_PAGE_TIMEOUT_MS);
    if (res.status === 404) return { status: "no_page" };
    if (!res.ok) throw new ArxivError(res.status);
    const page = readFullText(await res.text());
    if (page?.arxivId !== arxivId) throw new Error(`the page is not ${arxivId}`);

    const { version, license, parts } = page;
    if (!isOpenName(license)) return { status: "not_open", version, license, parts: [] };
    const readable = parts.some((part) => part.kind === "section");
    return { status: readable ? "stored" : "unreadable", version, license, parts: readable ? parts : [] };
}

/** Saves the result in place of an earlier one: all of it, or nothing. */
export async function saveFullText(db: pg.Pool, documentId: string, result: FullTextResult): Promise<void> {
    const { version, license, parts } = result.status === "no_page" ? { version: null, license: null, parts: [] } : result;
    await inTransaction(db, async (client) => {
        await client.query(DELETE_FULL_TEXT_SQL, [documentId]);
        await client.query(INSERT_FULL_TEXT_SQL, [documentId, result.status, version, license]);
        await client.query(INSERT_PARTS_SQL, [documentId, JSON.stringify(parts)]);
    });
}
