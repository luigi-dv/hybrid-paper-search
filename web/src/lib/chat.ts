import { call, type Paper, postJson, type Strategy } from "./api.ts";

/** The events of `POST /chat`. The API defines them in `src/chat/answer.ts`. */
export type Status = "answered" | "unsourced" | "no_answer" | "search_only" | "interrupted";

/** One text that the answer can cite: a passage or, without one, the abstract. */
export interface Source extends Paper {
    number: number;
    /** The exact place. */
    url: string;
}

/** The texts of one paper come one after the other. This puts them together. */
export function byPaper(sources: Source[]): Source[][] {
    const papers = new Map<string, Source[]>();
    for (const source of sources) papers.set(source.arxivId, [...(papers.get(source.arxivId) ?? []), source]);
    return [...papers.values()];
}

/** Milliseconds from the start, measured by the API. */
export interface Measured {
    model: string;
    searchMs: number;
    /** Missing when nothing was written. */
    firstWordMs?: number;
    ms: number;
}

export type ChatEvent =
    | { type: "sources"; sources: Source[]; strategy: Strategy }
    | { type: "text"; text: string }
    | ({ type: "done"; status: Status; cited: number[] } & Measured);

/** Reads server-sent events. EventSource cannot be used: it only sends GET. */
export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let rest = "";
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            const blocks = (rest + decoder.decode(value, { stream: true })).split("\n\n");
            rest = blocks.pop() ?? "";
            for (const block of blocks) {
                const type = /^event: (.*)$/m.exec(block)?.[1];
                const data = /^data: (.*)$/m.exec(block)?.[1];
                if (type && data) yield { type, ...JSON.parse(data) } as ChatEvent;
            }
        }
    } finally {
        await reader.cancel();
    }
}

export async function* ask(question: string, filters: Record<string, string>, signal: AbortSignal): AsyncGenerator<ChatEvent> {
    const res = await call(fetch, "/chat", { ...postJson({ ...filters, question }), signal });
    if (res.body) yield* readEvents(res.body);
}

export type Piece = { text: string } | { cite: number };

/** Splits an answer into text and source numbers. A number without a source stays text. */
export function pieces(answer: string, sources: number): Piece[] {
    return answer.split(/(\[\d+(?:\s*,\s*\d+)*\])/).flatMap((part): Piece[] => {
        const numbers = /^\[[\d,\s]+\]$/.test(part) ? part.slice(1, -1).split(",").map(Number) : [];
        if (numbers.length > 0 && numbers.every((n) => n >= 1 && n <= sources)) return numbers.map((cite) => ({ cite }));
        return part ? [{ text: part }] : [];
    });
}
