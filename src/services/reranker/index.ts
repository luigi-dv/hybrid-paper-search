import { RERANK_TIMEOUT_MS, SENTENCES_TIMEOUT_MS } from "@/constants";
import { postMl } from "@/services/ml/postMl";

/** How relevant each text is to the query, in the same order. Throws when the ML service fails. */
export async function rerankScores(query: string, texts: string[]): Promise<number[]> {
    return scoresFrom("/rerank", { query, texts }, texts, RERANK_TIMEOUT_MS);
}

/** How close each sentence is to the query, by a smaller and faster model. Like `rerankScores`. */
export async function sentenceScores(query: string, sentences: string[]): Promise<number[]> {
    return scoresFrom("/sentences", { query, sentences }, sentences, SENTENCES_TIMEOUT_MS);
}

async function scoresFrom(path: string, body: object, texts: string[], timeoutMs: number): Promise<number[]> {
    const { scores } = await postMl<{ scores: number[] }>(path, body, timeoutMs);
    if (scores.length !== texts.length) {
        throw new Error(`ML service returned ${scores.length} scores for ${texts.length} texts`);
    }
    return scores;
}
