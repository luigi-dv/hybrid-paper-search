import { sortHits } from "@/helpers";
import type { Hit } from "@/types";

/**
 * Reciprocal Rank Fusion, best first. A document scores the sum of 1 / (k + rank)
 * over the lists that contain it. Only ranks are used, so the lists may have
 * scores on different scales. A larger `k` makes the top ranks matter less.
 */
export function rrf(lists: Hit[][], k = 60): Hit[] {
    const totals = new Map<number, number>();
    for (const hits of lists) {
        for (const [i, { doc }] of hits.entries()) {
            totals.set(doc, (totals.get(doc) ?? 0) + 1 / (k + i + 1));
        }
    }
    return sortHits(Array.from(totals, ([doc, score]) => ({ doc, score })));
}

/**
 * Weighted sum of scores rescaled to 0..1, best first. `denseWeight` is 0 for
 * only BM25 and 1 for only dense. A document missing from a list gets 0 there.
 */
export function weighted(bm25: Hit[], dense: Hit[], denseWeight: number): Hit[] {
    const totals = new Map<number, number>();
    const lists = [
        { hits: bm25, weight: 1 - denseWeight },
        { hits: dense, weight: denseWeight },
    ];
    for (const { hits, weight } of lists) {
        const scores = hits.map((hit) => hit.score);
        const low = Math.min(...scores);
        const range = Math.max(...scores) - low;
        for (const { doc, score } of hits) {
            // All scores equal: every hit is as good as the best one.
            const scaled = range > 0 ? (score - low) / range : 1;
            totals.set(doc, (totals.get(doc) ?? 0) + weight * scaled);
        }
    }
    return sortHits(Array.from(totals, ([doc, score]) => ({ doc, score })));
}
