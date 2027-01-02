import {
    EMBED_QUERY_TIMEOUT_MS,
    ML_BREAKER_COOLDOWN_MS,
    ML_BREAKER_FAILURES,
} from "@/constants";
import { CircuitBreaker } from "@/helpers";
import { embed } from "@/services/embedding";
import { rerankScores, sentenceScores } from "@/services/reranker";

import { MlStatusError } from "./postMl";

/** The ML service as a search uses it: fails fast while the service is down or hangs. */
export interface MlClient {
    embedQuery: (text: string) => Promise<{ model: string; vector: number[] }>;
    rerank: (query: string, texts: string[]) => Promise<number[]>;
    /** How close each sentence is to the query. */
    sentences: (query: string, sentences: string[]) => Promise<number[]>;
}

export function createMlClient(): MlClient {
    // One breaker each: a slow reranker must not switch off the embeddings.
    const breaker = () =>
        new CircuitBreaker({
            failures: ML_BREAKER_FAILURES,
            cooldownMs: ML_BREAKER_COOLDOWN_MS,
            // A 4xx is about this request, or "busy" (429). The service itself works.
            isOutage: (err) => !(err instanceof MlStatusError && err.status < 500),
        });
    const embedding = breaker();
    const reranking = breaker();
    const choosing = breaker();

    return {
        embedQuery: (text) =>
            embedding.run(async () => {
                const { model, embeddings: [vector] } = await embed([text], true, EMBED_QUERY_TIMEOUT_MS);
                if (vector === undefined) throw new Error("ML service returned no vector");
                return { model, vector };
            }),
        rerank: (query, texts) => reranking.run(() => rerankScores(query, texts)),
        sentences: (query, sentences) => choosing.run(() => sentenceScores(query, sentences)),
    };
}
