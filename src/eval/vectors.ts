import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

import { BATCH_SIZE } from "@/constants";
import { sortHits } from "@/helpers";
import { embed } from "@/services/embedding";
import type { Hit } from "@/types";

interface Cache {
    /** Changes when the texts, their order or isQuery change. Each model has its own folder. */
    fingerprint: string;
    vectors: number[][];
}

export function fingerprint(texts: string[], isQuery: boolean): string {
    return createHash("sha256").update(JSON.stringify([texts, isQuery])).digest("hex");
}

/** One vector per text. Calls the ML service only when the cache does not match. */
export async function cachedVectors(
    path: string,
    texts: string[],
    isQuery: boolean,
): Promise<Float32Array[]> {
    const expected = fingerprint(texts, isQuery);
    if (existsSync(path)) {
        const cache = JSON.parse(readFileSync(path, "utf8")) as Cache;
        if (cache.fingerprint === expected) return cache.vectors.map((v) => Float32Array.from(v));
    }

    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        vectors.push(...(await embed(texts.slice(i, i + BATCH_SIZE), isQuery)).embeddings);
        console.error(`Embedded ${vectors.length}/${texts.length}`);
    }
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, JSON.stringify({ fingerprint: expected, vectors } satisfies Cache));
    return vectors.map((v) => Float32Array.from(v));
}

/**
 * Exact search: compares the query with every document, so HNSW errors cannot
 * mix with routing errors. Vectors have length 1: dot product = cosine similarity.
 */
export function searchVectors(docs: Float32Array[], query: Float32Array, limit: number): Hit[] {
    const hits = docs.map((vector, doc) => {
        let score = 0;
        for (let i = 0; i < query.length; i++) score += (vector[i] ?? 0) * (query[i] ?? 0);
        return { doc, score };
    });
    return sortHits(hits).slice(0, limit);
}
