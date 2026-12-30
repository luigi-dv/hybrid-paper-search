import type { Paper } from "@/types";

const filled = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const date = (value: unknown): value is string => filled(value) && !Number.isNaN(Date.parse(value));
const strings = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === "string");

/** Reads a queue message. Throws when it is not a complete paper, because anything can end up in a queue. */
export function parsePaper(body: string): Paper {
    const paper = JSON.parse(body) as Partial<Paper> | null;
    if (
        !filled(paper?.arxivId) || !filled(paper.title) || !filled(paper.abstract) ||
        !strings(paper.authors) || !date(paper.publishedDate)
    ) throw new Error("not a complete paper");
    const { arxivId, title, abstract, authors, publishedDate, categories, updatedDate, doi, journalRef } = paper;
    return {
        arxivId, title, abstract, authors, publishedDate,
        // Extra information. A paper without it is still worth having.
        categories: strings(categories) ? categories : [],
        updatedDate: date(updatedDate) ? updatedDate : null,
        doi: filled(doi) ? doi : null,
        journalRef: filled(journalRef) ? journalRef : null,
    };
}
