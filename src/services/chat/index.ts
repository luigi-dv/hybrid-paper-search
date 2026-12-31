import { CHAT_FIRST_WORD_TIMEOUT_MS, CHAT_MODEL, CHAT_PAUSE_TIMEOUT_MS, CHAT_URL } from "@/constants";

export interface Message {
    role: "system" | "user" | "assistant";
    content: string;
}

/** Writes an answer, piece by piece. Another provider, such as Bedrock, only needs this. */
export interface ChatModel {
    name: string;
    write: (messages: Message[], signal: AbortSignal) => AsyncIterable<string>;
    /** Throws when the model cannot be used. Does not load it. */
    check: (signal: AbortSignal) => Promise<void>;
}

/** A model that runs in Ollama. */
export function createOllamaModel(name = CHAT_MODEL, url = CHAT_URL): ChatModel {
    return {
        name,
        async check(signal) {
            const res = await fetch(`${url}/api/show`, {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ model: name }),
                signal,
            });
            await res.body?.cancel();
            if (!res.ok) throw new Error(`Chat model answered ${res.status}`);
        },
        async *write(messages, signal) {
            const late = new AbortController();
            const wait = (ms: number) => setTimeout(() => late.abort(new Error(`${name} was silent for ${ms} ms`)), ms);
            // The first word takes longer: the model may have to be loaded and reads the papers first.
            let timer = wait(CHAT_FIRST_WORD_TIMEOUT_MS);
            try {
                const res = await fetch(`${url}/api/chat`, {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                        model: name,
                        messages,
                        stream: true,
                        think: false,
                        // 0: the same question gets the same answer, and less is made up.
                        options: { temperature: 0, num_ctx: 8192, num_predict: 500 },
                    }),
                    signal: AbortSignal.any([signal, late.signal]),
                });
                if (!res.ok || !res.body) {
                    await res.body?.cancel();
                    throw new Error(`Chat model answered ${res.status}`);
                }
                // One JSON object per line.
                let rest = "";
                for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
                    clearTimeout(timer);
                    timer = wait(CHAT_PAUSE_TIMEOUT_MS);
                    const lines = (rest + chunk).split("\n");
                    rest = lines.pop() ?? "";
                    for (const line of lines) {
                        if (!line) continue;
                        const part = JSON.parse(line) as { message?: { content?: string }; error?: string };
                        if (part.error) throw new Error("Chat model failed while writing");
                        if (part.message?.content) yield part.message.content;
                    }
                }
            } finally {
                clearTimeout(timer);
            }
        },
    };
}
