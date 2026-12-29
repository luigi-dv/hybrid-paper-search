import assert from "node:assert/strict";
import { test } from "node:test";

import { ndcg } from "@/eval/metrics";
import { rrf } from "@/search/fusion";
import { chooseStrategy } from "@/search/router";
import type { RouterModel } from "@/types";

/** Hits in this order, with falling scores. */
const ranked = (...docs: number[]) => docs.map((doc, i) => ({ doc, score: 100 - i }));
const close = (a: number | undefined, b: number) =>
    assert.ok(a !== undefined && Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test("ndcg: known values", () => {
    close(ndcg(ranked(7, 8, 9), new Map([[7, 1]])), 1);
    close(ndcg(ranked(8, 7, 9), new Map([[7, 1]])), 0.63093);
    close(ndcg(ranked(8, 9), new Map([[7, 1]])), 0);
    // Grades 1 then 3, when 3 then 1 was possible.
    close(ndcg(ranked(1, 2), new Map([[1, 1], [2, 3]])), 0.796708);
});

test("ndcg: relevant documents that were missed lower the score", () => {
    close(ndcg(ranked(1), new Map([[1, 1], [2, 1]])), 0.613147);
});

test("ndcg: hits after k do not count", () => {
    close(ndcg(ranked(5, 6, 7), new Map([[7, 1]]), 2), 0);
    // Three relevant documents, but only two places: a full score is possible.
    close(ndcg(ranked(1, 2), new Map([[1, 1], [2, 1], [3, 1]]), 2), 1);
});

test("ndcg: no hits scores 0", () => {
    close(ndcg([], new Map([[1, 1]])), 0);
});

test("rrf: adds up reciprocal ranks", () => {
    const fused = rrf([ranked(1, 2), ranked(2, 3)], 60);
    assert.deepEqual(fused.map((h) => h.doc), [2, 1, 3]);
    close(fused[0]?.score, 1 / 62 + 1 / 61);
    close(fused[1]?.score, 1 / 61);
});

test("rrf: accepts empty lists", () => {
    assert.deepEqual(rrf([[], ranked(4, 5)]).map((h) => h.doc), [4, 5]);
    assert.deepEqual(rrf([[], []]), []);
});

const model: RouterModel = {
    features: ["maxIdf", "digits"],
    mean: [5, 0],
    scale: [2, 1],
    strategies: {
        bm25: { bias: 0, weights: [1, 1] },
        dense: { bias: 0, weights: [-1, 0] },
        hybrid: { bias: 0.5, weights: [0, 0] },
    },
    fallback: "hybrid",
};

test("router: picks the highest score", () => {
    // bm25: (9 - 5) / 2 = 2, dense: -2, hybrid: 0.5
    assert.equal(chooseStrategy({ maxIdf: 9, digits: 0 }, model), "bm25");
    // bm25: -2, dense: 2, hybrid: 0.5
    assert.equal(chooseStrategy({ maxIdf: 1, digits: 0 }, model), "dense");
});

test("router: standardises the signal before the dot product", () => {
    // bm25: (5.8 - 5) / 2 = 0.4, which is below hybrid's 0.5
    assert.equal(chooseStrategy({ maxIdf: 5.8, digits: 0 }, model), "hybrid");
    assert.equal(chooseStrategy({ maxIdf: 5.8, digits: 1 }, model), "bm25");
});

test("router: a tie goes to the fallback", () => {
    const flat = { bias: 0, weights: [0, 0] };
    const tied = { ...model, strategies: { bm25: flat, dense: flat, hybrid: flat } };
    assert.equal(chooseStrategy({ maxIdf: 5, digits: 0 }, tied), "hybrid");
});

test("router: a missing signal is an error", () => {
    assert.throws(() => chooseStrategy({ maxIdf: 5 }, model), /Missing signal: digits/);
});
