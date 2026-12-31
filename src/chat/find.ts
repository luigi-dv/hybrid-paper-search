import type pg from "pg";

import { CHAT_SOURCES } from "@/constants";
import { timed } from "@/helpers";
import type { Engine } from "@/plugins/engine";
import { hybridSearch } from "@/search/hybrid";

import type { Found } from "./answer";

/** The papers that an answer may use. */
export async function findPapers(
    db: pg.Pool, engine: Engine, question: string, onFailure: (err: unknown, message: string) => void,
): Promise<Found & { timings: Record<string, number> }> {
    const stages: Record<string, number> = {};
    const index = await timed(stages, "index", engine.index);
    const { results, strategy, timings } = await hybridSearch(db, index, engine.ml, question, { limit: CHAT_SOURCES, rerank: false, onFailure });
    const texts = new Map(index.chunks.map((chunk) => [chunk.arxivId, chunk.content]));
    return { results, strategy, timings: { ...stages, ...timings }, abstracts: results.map(({ arxivId }) => texts.get(arxivId) ?? "") };
}
