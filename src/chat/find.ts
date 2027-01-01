import type pg from "pg";

import { CHAT_ABSTRACTS, CHAT_ABSTRACTS_ONLY, CHAT_PASSAGES } from "@/constants";
import { timed } from "@/helpers";
import type { Engine } from "@/plugins/engine";
import type { SearchFilters } from "@/search/filters";
import { hybridSearch, selectPassages } from "@/search/hybrid";

import type { Found, FoundText } from "./answer";

/**
 * The texts that an answer may use: the passages nearest to the question, and the abstracts of the best papers.
 * With filters, only texts of the papers that they allow.
 * The texts of one paper are together, and the best paper is first.
 */
export async function findTexts(
    db: pg.Pool, engine: Engine, question: string, filters: SearchFilters, onFailure: (err: unknown, message: string) => void,
): Promise<Found & { timings: Record<string, number> }> {
    const stages: Record<string, number> = {};
    const index = await timed(stages, "index", engine.index);
    const { results, passageIds, strategy, timings } = await hybridSearch(db, index, engine.ml, question, {
        limit: CHAT_ABSTRACTS_ONLY, rerank: false, filters, fullText: true, onFailure,
    });
    const ids = passageIds.slice(0, CHAT_PASSAGES);
    const found = ids.length > 0 ? await timed(stages, "passages", () => selectPassages(db, ids)) : undefined;
    const passages = ids.flatMap((id) => found?.get(id) ?? []);

    const abstracts = results.slice(0, passages.length > 0 ? CHAT_ABSTRACTS : CHAT_ABSTRACTS_ONLY).map(({ arxivId }) => arxivId);
    const texts = [...new Set([...abstracts, ...passages.map(({ arxivId }) => arxivId)])].flatMap((arxivId): FoundText[] => {
        const chunk = index.chunks.find((paper) => paper.arxivId === arxivId);
        if (!chunk) return []; // added a moment ago: the next question finds it
        const { title, authors, publishedDate, categories, content } = chunk;
        const paper = { arxivId, title, authors, publishedDate, categories };
        return [
            ...(abstracts.includes(arxivId) ? [{ ...paper, text: content }] : []),
            ...passages.filter((passage) => passage.arxivId === arxivId).map((passage) => ({ ...paper, passage, text: passage.text })),
        ];
    });
    return { texts, strategy, timings: { ...stages, ...timings, passages: (stages.passages ?? 0) + (timings.passages ?? 0) } };
}
