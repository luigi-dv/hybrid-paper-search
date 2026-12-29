import assert from "node:assert/strict";
import { test } from "node:test";

import { Bm25Index, tokenize } from "@/search/bm25";
import { weighted } from "@/search/fusion";
import { ALL_FEATURES, extractSignals } from "@/search/signals";

const docs = (hits: { doc: number }[]) => hits.map((hit) => hit.doc);

test("tokenize lowercases, stems and drops stop words", () => {
    assert.deepEqual(tokenize("The Networks of BM25, é"), ["network", "bm25", "é"]);
});

test("BM25 needs one shared word and prefers rare words", () => {
    const index = new Bm25Index(["common networks", "common rareword", "common words", "nothing"]);
    assert.deepEqual(docs(index.search("network", 10)), [0]);
    const hits = index.search("common rareword", 10);
    assert.equal(hits[0]?.doc, 1);
    assert.equal(hits.length, 3);
});

test("BM25 matches a score computed by hand", () => {
    // Both documents have average length, so the length part of the formula is 1.
    const [hit] = new Bm25Index(["cat cat", "dog fish"]).search("cat", 1);
    const idf = Math.log(1 + 1.5 / 1.5);
    assert.ok(Math.abs((hit?.score ?? 0) - (idf * 2 * 2.2) / (2 + 1.2)) < 1e-9);
});

test("BM25 survives odd queries and an empty index", () => {
    const index = new Bm25Index(["some text"]);
    for (const query of ["", "the of", '"unclosed AND (', "constructor __proto__", "日本語"]) {
        assert.deepEqual(index.search(query, 10), [], query);
    }
    assert.deepEqual(new Bm25Index([]).search("text", 10), []);
});

test("weighted fusion: the ends follow one method", () => {
    const bm25 = [{ doc: 1, score: 30 }, { doc: 2, score: 20 }, { doc: 3, score: 10 }];
    const dense = [{ doc: 3, score: 0.9 }, { doc: 2, score: 0.8 }, { doc: 1, score: 0.7 }];
    assert.deepEqual(docs(weighted(bm25, dense, 0)), [1, 2, 3]);
    assert.deepEqual(docs(weighted(bm25, dense, 1)), [3, 2, 1]);
});

test("weighted fusion handles equal scores and empty lists", () => {
    const equal = [{ doc: 1, score: 5 }, { doc: 2, score: 5 }];
    assert.deepEqual(weighted(equal, [], 0.5), [{ doc: 1, score: 0.5 }, { doc: 2, score: 0.5 }]);
    assert.deepEqual(weighted([], [], 0.5), []);
});

test("signals: cue words match whole words only", () => {
    const index = new Bm25Index(["text"]);
    assert.equal(extractSignals("is not useful", index).negation, 1);
    assert.equal(extractSignals("a notable note", index).negation, 0);
    assert.equal(extractSignals("better than mTOR", index).comparison, 1);
});

test("signals: form, missing words and IDF", () => {
    const index = new Bm25Index(["protein cell", "protein"]);
    const s = extractSignals("IL-2 protein unknownword", index);
    assert.deepEqual([s.digits, s.hyphens, s.acronym, s.innerCapitals], [1, 1, 1, 0]);
    assert.equal(s.missingTerms, 3 / 4, "il, 2 and unknownword are missing");
    assert.equal(s.maxIdf, index.idf("protein"));
    assert.equal(extractSignals("mTOR", index).innerCapitals, 1);
});

test("signals: every feature is a finite number, even for an empty query", () => {
    const signals = extractSignals("", new Bm25Index(["text"]));
    assert.deepEqual(Object.keys(signals).sort(), [...ALL_FEATURES].sort());
    assert.ok(Object.values(signals).every(Number.isFinite));
});
