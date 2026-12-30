import type pg from "pg";

import { CHAT_SOURCES } from "@/constants";
import type { Engine } from "@/plugins/engine";
import { hybridSearch } from "@/search/hybrid";

import type { Found } from "./answer";

/** The papers that an answer may use. */
export async function findPapers(
    db: pg.Pool, engine: Engine, question: string, onFailure: (err: unknown, message: string) => void,
): Promise<Found> {
    const index = await engine.index();
    const { results } = await hybridSearch(db, index, engine.ml, question, { limit: CHAT_SOURCES, rerank: false, onFailure });
    const texts = new Map(index.chunks.map((chunk) => [chunk.arxivId, chunk.content]));
    return { results, abstracts: results.map(({ arxivId }) => texts.get(arxivId) ?? "") };
}
