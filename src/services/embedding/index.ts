import { postMl } from "@/services/ml/postMl";

export interface Embeddings {
    /** The model and its version, e.g. "BAAI/bge-small-en-v1.5@5c38ec7c405e". */
    model: string;
    embeddings: number[][];
}

/**
 * Returns one vector per text, in the same order, and which model made them.
 * Set isQuery to true only for text typed by a user in a search box.
 * With timeoutMs the call is aborted (and throws) when the ML service does not
 * answer in time. The loader sets no timeout: a batch of 32 may be slow.
 */
export async function embed(
    texts: string[],
    isQuery = false,
    timeoutMs?: number,
): Promise<Embeddings> {
    const { model, embeddings } = await postMl<Embeddings>(
        "/embed",
        { texts, is_query: isQuery },
        timeoutMs,
    );
    if (embeddings.length !== texts.length) {
        throw new Error(`ML service returned ${embeddings.length} vectors for ${texts.length} texts`);
    }
    if (!model) throw new Error("ML service did not say which model it uses");
    return { model, embeddings };
}
