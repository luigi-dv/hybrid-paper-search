import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { loadDataset } from "@/eval/dataset";
import { type Example, fitRouter } from "@/eval/fit";
import { pairedBootstrap } from "@/eval/metrics";
import { searchVectors } from "@/eval/vectors";

const dir = mkdtempSync(join(tmpdir(), "hps-"));
after(() => rmSync(dir, { recursive: true }));
mkdirSync(join(dir, "qrels"));
const jsonl = (rows: object[]) => rows.map((row) => JSON.stringify(row)).join("\n");
const qrels = (rows: string[]) => ["query-id\tcorpus-id\tscore", ...rows].join("\n");
writeFileSync(
    join(dir, "corpus.jsonl"),
    jsonl([{ _id: "d1", title: "Cats", text: "purr" }, { _id: "d2", title: "", text: "Dogs bark" }]),
);
writeFileSync(
    join(dir, "queries.jsonl"),
    jsonl([{ _id: "q1", text: "cat" }, { _id: "q2", text: "shared" }, { _id: "q3", text: "shared" }]),
);
writeFileSync(join(dir, "qrels", "train.tsv"), qrels(["q1\td1\t2", "q1\td2\t0", "q2\td2\t1"]));
writeFileSync(join(dir, "qrels", "test.tsv"), qrels(["q3\td2\t1"]));

test("train leaves out test queries and zero grades", () => {
    const data = loadDataset(dir, "train");
    assert.deepEqual(data.docs, ["Cats purr", "Dogs bark"]);
    assert.deepEqual(data.queries, [{ id: "q1", text: "cat", relevant: new Map([[0, 2]]) }]);
});

test("the test split is locked", () => {
    assert.throws(() => loadDataset(dir, "test"), /locked/);
    assert.equal(loadDataset(dir, "test", true).queries.length, 1);
});

test("vector search sorts by similarity and breaks ties by number", () => {
    const docs = [[0, 1], [1, 0], [1, 0]].map((v) => Float32Array.from(v));
    const hits = searchVectors(docs, Float32Array.from([1, 0]), 2);
    assert.deepEqual(hits, [{ doc: 1, score: 1 }, { doc: 2, score: 1 }]);
});

test("the bootstrap is repeatable, and its interval contains the mean", () => {
    const a = Array.from({ length: 200 }, (_, i) => (i % 7) / 7);
    const b = Array.from({ length: 200 }, (_, i) => (i % 5) / 5);
    const first = pairedBootstrap(a, b, 2_000);
    assert.deepEqual(first, pairedBootstrap(a, b, 2_000));
    assert.ok(first.low < first.mean && first.mean < first.high);
});

test("the bootstrap keeps queries paired", () => {
    // Very different queries, always the same difference: the interval has no width.
    const b = Array.from({ length: 100 }, (_, i) => i / 100);
    const { low, high } = pairedBootstrap(b.map((x) => x + 0.1), b, 1_000);
    assert.ok(Math.abs(low - 0.1) < 1e-9 && Math.abs(high - 0.1) < 1e-9);
});

test("the fit learns which signal favours which strategy", () => {
    const examples: Example[] = Array.from({ length: 40 }, (_, i) => ({
        signals: { rare: i % 2, constant: 3 },
        scores: i % 2 ? { bm25: 1, dense: 0, hybrid: 0 } : { bm25: 0, dense: 1, hybrid: 0 },
    }));
    const { strategies, scale } = fitRouter(examples, ["rare", "constant"]);
    assert.ok((strategies.bm25.weights[0] ?? 0) > 0.3);
    assert.ok((strategies.dense.weights[0] ?? 0) < -0.3);
    assert.equal(strategies.bm25.weights[1], 0, "a constant signal teaches nothing");
    assert.equal(scale[1], 1);
});
