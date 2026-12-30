import { nameWords, parseArxivId, sortHits } from "@/helpers";
import type { PaperIndex } from "@/services/paperIndex";
import type { Hit } from "@/types";

import { tokenize } from "./bm25";

/**
 * Papers that the query names directly: an arXiv id or link, or one author's name.
 * Vectors know nothing about names, so without this a name finds almost anything.
 */
export function namedPapers(index: PaperIndex, query: string): number[] {
    const arxivId = parseArxivId(query);
    if (arxivId !== undefined) return docsWhere(index, (chunk) => chunk.arxivId === arxivId);

    const words = nameWords(query);
    if (words.length === 0) return [];
    // "Long" or "Rose" alone is a name only when no paper uses it as a normal word.
    if (words.length === 1 && tokenize(query).some((term) => index.contentTerms.has(term))) return [];
    return docsWhere(index, (chunk) =>
        words.every((word) => chunk.authorWords.includes(word)) &&
        // All words in the same name: "Maria Chen" is not a paper by Maria Silva and Wei Chen.
        chunk.authors.some((author) => {
            const name = nameWords(author);
            return words.every((word) => name.includes(word));
        }));
}

const docsWhere = ({ chunks }: PaperIndex, test: (chunk: PaperIndex["chunks"][number]) => boolean): number[] =>
    chunks.flatMap((chunk, doc) => (test(chunk) ? [doc] : []));

/** Puts these documents above all others, and keeps the order otherwise. */
export function promote(hits: Hit[], docs: number[]): Hit[] {
    if (docs.length === 0) return hits;
    const scores = new Map(hits.map(({ doc, score }) => [doc, score]));
    const top = Math.max(0, hits[0]?.score ?? 0) + 1;
    const named = docs.map((doc) => ({ doc, score: top + Math.max(0, scores.get(doc) ?? 0) }));
    const chosen = new Set(docs);
    return [...sortHits(named), ...hits.filter(({ doc }) => !chosen.has(doc))];
}
