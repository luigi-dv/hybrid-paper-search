/**
 * Compares the search methods on the SciFact train split: `npm run eval`.
 * Everything that is tuned is tuned on 4/5 of the queries and scored on the rest.
 */
import { join } from "node:path";

import { HYBRID_DENSE_WEIGHT, HYBRID_DEPTH, ML_URL } from "@/constants";
import { loadDataset } from "@/eval/dataset";
import { type Example, fitRouter, STRATEGIES } from "@/eval/fit";
import { mean, ndcg, pairedBootstrap } from "@/eval/metrics";
import { cachedVectors, searchVectors } from "@/eval/vectors";
import { Bm25Index } from "@/search/bm25";
import { rrf, weighted } from "@/search/fusion";
import { chooseStrategy } from "@/search/router";
import { ALL_FEATURES, extractSignals, IDF_FEATURES } from "@/search/signals";
import type { Hit } from "@/types";

const FOLDS = 5;
const DENSE_WEIGHTS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];

const { docs, queries } = loadDataset(join("data", "scifact"), "train");
// The model that the ML service uses now. Its version is in the name, so the vectors never get mixed.
const { model } = (await (await fetch(`${ML_URL}/health/ready`)).json()) as { model: string };
const cache = join("data", "cache", model.replace("/", "_"));
const docVectors = await cachedVectors(join(cache, "scifact-docs.json"), docs, false);
const queryVectors = await cachedVectors(
    join(cache, "scifact-train.json"),
    queries.map((q) => q.text),
    true,
);
const index = new Bm25Index(docs);

// Every score below is a list with one nDCG@10 per query, in the same order.
const rankings = queries.map((query, i) => ({
    query,
    bm25: index.search(query.text, HYBRID_DEPTH),
    dense: searchVectors(docVectors, queryVectors[i] ?? new Float32Array(), HYBRID_DEPTH),
}));
const evaluate = (rank: (r: (typeof rankings)[number]) => Hit[]) =>
    rankings.map((r) => ndcg(rank(r), r.query.relevant));

const bm25 = evaluate((r) => r.bm25);
const dense = evaluate((r) => r.dense);
const reciprocal = evaluate((r) => rrf([r.bm25, r.dense]));
// The weight was chosen on these same queries, which favours the routers a little.
const hybrid = evaluate((r) => weighted(r.bm25, r.dense, HYBRID_DENSE_WEIGHT));
const blends = DENSE_WEIGHTS.map((w) => evaluate((r) => weighted(r.bm25, r.dense, w)));

const examples: Example[] = queries.map((query, i) => ({
    signals: extractSignals(query.text, index),
    scores: { bm25: bm25[i] ?? 0, dense: dense[i] ?? 0, hybrid: hybrid[i] ?? 0 },
}));

/** For each fold, `choose` sees the other folds and returns a score per held-out query. */
function crossValidate(choose: (trainRows: number[]) => (row: number) => number): number[] {
    const rows = queries.map((_, i) => i);
    const result: number[] = [];
    for (let fold = 0; fold < FOLDS; fold++) {
        const scoreOf = choose(rows.filter((i) => i % FOLDS !== fold));
        for (const i of rows.filter((i) => i % FOLDS === fold)) result[i] = scoreOf(i);
    }
    return result;
}

const bestOf = (candidates: number[][]) =>
    crossValidate((train) => {
        const average = (scores: number[]) => mean(train.map((i) => scores[i] ?? 0));
        const best = candidates.reduce((a, b) => (average(b) > average(a) ? b : a));
        return (i) => best[i] ?? 0;
    });
const routed = (features: string[]) =>
    crossValidate((train) => {
        const model = fitRouter(train.flatMap((i) => examples[i] ?? []), features);
        return (i) => {
            const example = examples[i];
            return example ? example.scores[chooseStrategy(example.signals, model)] : 0;
        };
    });
const highest = (lists: number[][]) => queries.map((_, i) => Math.max(...lists.map((l) => l[i] ?? 0)));

const blend = bestOf(blends);
const bestFixed = bestOf([bm25, dense, reciprocal, ...blends]);
const methods: Record<string, number[]> = {
    bm25,
    dense,
    RRF: reciprocal,
    "weighted fusion": blend,
    "best fixed": bestFixed,
    "router, IDF only": routed(IDF_FEATURES),
    "router, all signals": routed(ALL_FEATURES),
    oracle: highest([bm25, dense, hybrid]),
};

console.log(`SciFact train, ${queries.length} queries, nDCG@10, ${model}\n`);
console.log(`dense weight: ${DENSE_WEIGHTS.map((w, i) => `${w} ${mean(blends[i] ?? []).toFixed(4)}`).join(", ")}\n`);
console.log("method               score   minus best fixed [95% interval]");
for (const [name, scores] of Object.entries(methods)) {
    const d = pairedBootstrap(scores, bestFixed);
    const numbers = [d.mean, d.low, d.high].map((n) => (n >= 0 ? "+" : "") + n.toFixed(4));
    console.log(
        `${name.padEnd(20)} ${mean(scores).toFixed(4)}  ${numbers[0]} [${numbers[1]}, ${numbers[2]}]`,
    );
}

// The oracle takes a maximum of noisy scores, so it always looks good. Three
// versions of RRF that hardly differ show how much of that is only noise.
const variants = [10, 60, 100].map((k) => evaluate((r) => rrf([r.bm25, r.dense], k)));
const noise = mean(highest(variants)) - Math.max(...variants.map(mean));
const differ = examples.filter((e) => new Set(STRATEGIES.map((s) => e.scores[s])).size > 1).length;
console.log(`\nOracle noise floor: ${noise.toFixed(4)}`);
console.log(`Queries where the strategies differ: ${differ} of ${queries.length}`);
