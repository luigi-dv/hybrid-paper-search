import { stemmer } from "stemmer";

import { sortHits } from "@/helpers";
import type { Hit } from "@/types";

// The usual defaults: K1 limits how much a repeated word counts, B how much
// long documents are penalised.
const K1 = 1.2;
const B = 0.75;

// The short English list that Lucene uses.
const STOP_WORDS = new Set(
    ("a an and are as at be but by for if in into is it no not of on or such that the their " +
        "then there these they this to was will with").split(" "),
);

/** Lowercase words without stop words, stemmed. Used for documents and for queries. */
export function tokenize(text: string): string[] {
    const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    return words.filter((word) => !STOP_WORDS.has(word)).map((word) => stemmer(word));
}

/** An in-memory BM25 index over a fixed list of texts. */
export class Bm25Index {
    /** term -> document number -> how often the term appears there */
    private readonly postings = new Map<string, Map<number, number>>();
    private readonly lengths: number[] = [];
    private readonly averageLength: number;

    constructor(texts: string[]) {
        for (const [doc, text] of texts.entries()) {
            const terms = tokenize(text);
            this.lengths.push(terms.length);
            for (const term of terms) {
                let docs = this.postings.get(term);
                if (docs === undefined) this.postings.set(term, (docs = new Map()));
                docs.set(doc, (docs.get(doc) ?? 0) + 1);
            }
        }
        const total = this.lengths.reduce((sum, length) => sum + length, 0);
        this.averageLength = total / Math.max(texts.length, 1);
    }

    /** How rare a stemmed term is, or undefined when no document contains it. */
    idf(term: string): number | undefined {
        const found = this.postings.get(term)?.size;
        if (found === undefined) return undefined;
        return Math.log(1 + (this.lengths.length - found + 0.5) / (found + 0.5));
    }

    /** The best `limit` documents that share at least one word with the query, among `allowed` when given. */
    search(query: string, limit: number, allowed?: Set<number>): Hit[] {
        const scores = new Map<number, number>();
        for (const term of tokenize(query)) {
            const idf = this.idf(term) ?? 0;
            for (const [doc, count] of this.postings.get(term) ?? []) {
                if (allowed && !allowed.has(doc)) continue;
                const length = (this.lengths[doc] ?? 0) / this.averageLength;
                const weight = (count * (K1 + 1)) / (count + K1 * (1 - B + B * length));
                scores.set(doc, (scores.get(doc) ?? 0) + idf * weight);
            }
        }
        return sortHits(Array.from(scores, ([doc, score]) => ({ doc, score }))).slice(0, limit);
    }
}
