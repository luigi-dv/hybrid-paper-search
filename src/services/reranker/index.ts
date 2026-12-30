import { RERANK_TIMEOUT_MS } from "@/constants";
import { postMl } from "@/services/ml/postMl";

/** How relevant each text is to the query, in the same order. Throws when the ML service fails. */
export async function rerankScores(query: string, texts: string[]): Promise<number[]> {
    const { scores } = await postMl<{ scores: number[] }>("/rerank", { query, texts }, RERANK_TIMEOUT_MS);
    if (scores.length !== texts.length) {
        throw new Error(`ML service returned ${scores.length} scores for ${texts.length} texts`);
    }
    return scores;
}
