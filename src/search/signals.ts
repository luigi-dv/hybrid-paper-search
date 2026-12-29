import { type Bm25Index, tokenize } from "@/search/bm25";
import type { Signals } from "@/types";

export const IDF_FEATURES = ["maxIdf", "meanIdf"];
export const ALL_FEATURES = [
    ...IDF_FEATURES,
    "comparison",
    "negation",
    "cause",
    "definition",
    "time",
    "digits",
    "hyphens",
    "acronym",
    "innerCapitals",
    "missingTerms",
    "length",
];

const CUES = {
    comparison: /\b(than|versus|vs|compared?|comparison|better|worse|differ\w*)\b/i,
    negation: /\b(not?|without|never|cannot|lacks?|neither|nor)\b|n't\b/i,
    cause: /\b(why|causes?|caused|because|due to|leads? to|results? in)\b/i,
    definition: /\b(what is|what are|define|definition|meaning|means)\b/i,
    time: /\b(when|before|after|during|recent|since|years?|(19|20)\d\d)\b/i,
    digits: /\p{N}/u,
    hyphens: /[\p{L}\p{N}]-[\p{L}\p{N}]/u,
    acronym: /(?<![\p{L}\p{N}])\p{Lu}{2,}\p{N}*(?![\p{L}\p{N}])/u,
    innerCapitals: /\p{Ll}\p{Lu}/u,
};

/** Reads the query once, before any retrieval. Cue signals are 0 or 1. */
export function extractSignals(query: string, index: Bm25Index): Signals {
    const signals: Signals = {};
    for (const [name, pattern] of Object.entries(CUES)) {
        signals[name] = pattern.test(query) ? 1 : 0;
    }

    // Words that no document contains have no IDF, so they are counted apart.
    const terms = tokenize(query);
    const known = terms.map((term) => index.idf(term)).filter((idf) => idf !== undefined);
    signals.maxIdf = Math.max(0, ...known);
    signals.meanIdf = known.reduce((sum, idf) => sum + idf, 0) / Math.max(known.length, 1);
    signals.missingTerms = (terms.length - known.length) / Math.max(terms.length, 1);
    signals.length = Math.log(1 + terms.length);
    return signals;
}
