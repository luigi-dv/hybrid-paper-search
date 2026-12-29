import type { Relevant } from "@/eval/dataset";
import type { Hit } from "@/types";

/**
 * nDCG of the first `k` hits, between 0 and 1. A hit counts less the lower it
 * is ranked. The ideal order contains all relevant documents, not only the ones
 * that were found: missing a relevant document must lower the score.
 * Returns 0 when the query has no relevant documents.
 */
export function ndcg(hits: Hit[], relevant: Relevant, k = 10): number {
    const ideal = dcg([...relevant.values()].sort((a, b) => b - a).slice(0, k));
    if (ideal === 0) return 0;
    return dcg(hits.slice(0, k).map((hit) => relevant.get(hit.doc) ?? 0)) / ideal;
}

/** Adds up grade / log2(rank + 1). The first rank is 1, so index 0 divides by log2(2) = 1. */
function dcg(grades: number[]): number {
    return grades.reduce((sum, grade, i) => sum + grade / Math.log2(i + 2), 0);
}

/** A difference between two methods, with its 95% interval. */
export interface Interval {
    mean: number;
    low: number;
    high: number;
}

export function mean(values: number[]): number {
    return values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);
}

/**
 * Mean of a[i] - b[i], where both are scores of the same query. The interval
 * comes from drawing the queries again, with replacement, many times.
 */
export function pairedBootstrap(a: number[], b: number[], resamples = 10_000, seed = 42): Interval {
    if (a.length !== b.length || a.length === 0) {
        throw new Error("Both methods need a score for the same queries");
    }
    // One difference per query: drawing it keeps the two methods paired.
    const differences = a.map((value, i) => value - (b[i] ?? 0));
    const random = seededRandom(seed);
    const means = new Float64Array(resamples);
    for (let r = 0; r < resamples; r++) {
        let sum = 0;
        for (let i = 0; i < differences.length; i++) {
            sum += differences[Math.floor(random() * differences.length)] ?? 0;
        }
        means[r] = sum / differences.length;
    }
    means.sort();
    return {
        mean: mean(differences),
        low: means[Math.floor(resamples * 0.025)] ?? NaN,
        high: means[Math.ceil(resamples * 0.975) - 1] ?? NaN,
    };
}

/** mulberry32: small and repeatable, unlike Math.random. Not for security. */
function seededRandom(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
