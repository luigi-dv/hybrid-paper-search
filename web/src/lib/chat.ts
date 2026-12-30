/** The events of `POST /chat`. The API defines them in `src/chat/answer.ts`. */
export type Status = "answered" | "unsourced" | "no_answer" | "search_only" | "interrupted";

export interface Source {
    number: number;
    arxivId: string;
    title: string;
    url: string;
    authors: string[];
    publishedDate: string | null;
}

export type ChatEvent =
    | { type: "sources"; sources: Source[] }
    | { type: "text"; text: string }
    | { type: "done"; status: Status; cited: number[] };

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

/** A problem that the user can read. */
export class ChatError extends Error {}

export async function* ask(question: string, signal: AbortSignal): AsyncGenerator<ChatEvent> {
    const res = await fetch("/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question }),
        signal,
    });
    if (res.status === 429) throw new ChatError("Too many questions in a short time. Wait a minute, then ask again.");
    if (!res.ok || !res.body) throw new ChatError("The paper search is not available right now. Try again in a moment.");
    yield* readEvents(res.body);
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
