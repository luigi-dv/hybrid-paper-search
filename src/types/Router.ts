/** How a query can be answered. "hybrid" is BM25 and dense merged with weighted fusion. */
export type Strategy = "bm25" | "dense" | "hybrid";

/** Cheap facts about a query, by name. See src/search/signals.ts. */
export type Signals = Record<string, number>;

/** Fitted offline by src/eval/fit.ts. At runtime it is only read. */
export interface RouterModel {
    /** Which signals are used. Every array below has the same order and length. */
    features: string[];
    /** A signal enters the dot product as (value - mean) / scale. */
    mean: number[];
    scale: number[];
    strategies: Record<Strategy, { bias: number; weights: number[] }>;
    /** Used when the router has no clear preference. */
    fallback: Strategy;
}
