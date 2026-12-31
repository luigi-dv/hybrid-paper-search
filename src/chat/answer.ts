import type { CircuitBreaker } from "@/helpers";
import type { HybridResponse } from "@/search/hybrid";
import type { ChatModel } from "@/services/chat";
import type { IndexedChunk, Passage } from "@/types";

import { chatMessages, NO_ANSWER } from "./prompt";

/**
 * - `answered`: at least one source is cited.
 * - `unsourced`: an answer without any valid source. Show it with a warning.
 * - `no_answer`: the papers do not contain the answer.
 * - `search_only`: the chat model is not available. The sources are still useful.
 * - `interrupted`: the model stopped in the middle.
 */
export type ChatStatus = "answered" | "unsourced" | "no_answer" | "search_only" | "interrupted";

/** One text that the model may use: a passage of the full text or, without `passage`, the abstract. */
export type FoundText = Pick<IndexedChunk, "arxivId" | "title" | "authors" | "publishedDate" | "categories"> & {
    passage?: Passage;
    text: string;
};

/** A text as the page shows it. `number` is what the answer cites, and `url` the exact place. */
export type Source = Omit<FoundText, "text"> & { number: number; url: string };

export type ChatEvent =
    | { type: "sources"; sources: Source[]; strategy: HybridResponse["strategy"] }
    | { type: "text"; text: string }
    | { type: "done"; status: ChatStatus; cited: number[] };

export interface Found {
    /** Texts of the same paper are together. */
    texts: FoundText[];
    /** "bm25" when the ML service did not answer. */
    strategy: HybridResponse["strategy"];
}

interface Options {
    model: ChatModel;
    breaker: CircuitBreaker;
    signal: AbortSignal;
    onFailure: (err: unknown) => void;
}

/** Numbers in square brackets that belong to a source, without repeats. */
export function citedSources(text: string, sources: number): number[] {
    const numbers = [...text.matchAll(/\[(\d+(?:\s*,\s*\d+)*)\]/g)].flatMap((match) => (match[1] ?? "").split(",").map(Number));
    return [...new Set(numbers)].filter((n) => n >= 1 && n <= sources).sort((a, b) => a - b);
}

/** How many characters at the end could still become NO_ANSWER. */
function undecided(text: string): number {
    for (let length = Math.min(NO_ANSWER.length, text.length); length > 0; length--) {
        if (NO_ANSWER.startsWith(text.slice(-length))) return length;
    }
    return 0;
}

/** Answers a question from the texts that search found. The sources come first, then the text. */
export async function* answer(question: string, found: Found, { model, breaker, signal, onFailure }: Options): AsyncGenerator<ChatEvent> {
    const sources = found.texts.map(({ text: _, ...source }, i) =>
        ({ ...source, number: i + 1, url: source.passage?.url ?? `https://arxiv.org/abs/${source.arxivId}` }));
    yield { type: "sources", sources, strategy: found.strategy };
    if (sources.length === 0) return yield { type: "done", status: "no_answer", cited: [] };

    let text = "";
    let sent = 0;
    try {
        const words = model.write(chatMessages(question, found.texts), signal)[Symbol.asyncIterator]();
        // The breaker decides on the first word: after that the model is clearly up.
        let next = await breaker.run(() => words.next());
        while (!next.done) {
            text += next.value;
            if (text.includes(NO_ANSWER)) {
                await words.return?.(undefined);
                return yield { type: "done", status: "no_answer", cited: [] };
            }
            const ready = text.length - undecided(text);
            if (ready > sent) yield { type: "text", text: text.slice(sent, ready) };
            sent = Math.max(sent, ready);
            next = await words.next();
        }
    } catch (err) {
        if (signal.aborted) return; // the user left, so nobody reads this
        onFailure(err);
        return yield { type: "done", status: text ? "interrupted" : "search_only", cited: citedSources(text, sources.length) };
    }
    if (text.length > sent) yield { type: "text", text: text.slice(sent) };
    const cited = citedSources(text, sources.length);
    const status = cited.length > 0 ? "answered" : text.trim() ? "unsourced" : "no_answer";
    yield { type: "done", status, cited };
}
