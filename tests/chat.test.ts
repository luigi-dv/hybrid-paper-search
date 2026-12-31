/** The chat with fake papers and a fake model. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

import { answer, type ChatEvent, type Found, citedSources } from "@/chat/answer";
import { chatMessages } from "@/chat/prompt";
import { CircuitBreaker } from "@/helpers";
import { type ChatModel, createOllamaModel } from "@/services/chat";

const paper = (arxivId: string) => ({ arxivId, title: `Title ${arxivId}`, authors: ["N"], publishedDate: "2026-12-30", categories: [] });
const passage = { arxivId: "b", label: "Section 4.2", heading: "Results", text: "Text of b.", url: "https://arxiv.org/html/bv1#S4.SS2", license: "CC BY 4.0" };
const found: Found = { texts: [{ ...paper("a"), text: "Text of a." }, { ...paper("b"), passage, text: passage.text }], strategy: "hybrid" };

/** Writes these pieces. An error in the list is thrown at that point. */
const says = (...pieces: (string | Error)[]): ChatModel => ({
    name: "fake",
    check: async () => {},
    async *write() {
        for (const piece of pieces) {
            if (piece instanceof Error) throw piece;
            yield piece;
        }
    },
});

async function run(model: ChatModel, { papers = found, signal = new AbortController().signal, breaker = new CircuitBreaker({ failures: 3, cooldownMs: 1000 }) } = {}) {
    const events: ChatEvent[] = [], failures: unknown[] = [];
    for await (const event of answer("q", papers, { model, breaker, signal, onFailure: (err) => failures.push(err) })) events.push(event);
    const text = events.map((event) => (event.type === "text" ? event.text : "")).join("");
    const done = events.at(-1);
    return { events, text, failures, done: done?.type === "done" ? done : undefined };
}

test("the sources come first, then the text, then which sources were used", async () => {
    const { events, text, done } = await run(says("It is ", "blue [2]", "."));
    assert.equal(events[0]?.type, "sources");
    assert.deepEqual(events[0]?.type === "sources" && events[0].sources.map(({ number, url }) => [number, url]),
        [[1, "https://arxiv.org/abs/a"], [2, "https://arxiv.org/html/bv1#S4.SS2"]]);
    assert.equal(text, "It is blue [2].");
    assert.deepEqual(done, { type: "done", status: "answered", cited: [2] });
});

test("no part of the no-answer mark is ever shown, also when it arrives in pieces", async () => {
    for (const pieces of [["NO_ANSWER"], ["NO", "_ANS", "WER"], ["N", "O_ANSWER\n"]]) {
        const { text, done } = await run(says(...pieces));
        assert.deepEqual([text, done?.status], ["", "no_answer"]);
    }
    const { text } = await run(says("NO", "RMAL text [1] with N", "O"));
    assert.equal(text, "NORMAL text [1] with NO");
});

test("an answer without a real source is marked", async () => {
    for (const text of ["It is blue.", "It is blue [7]."]) assert.equal((await run(says(text))).done?.status, "unsourced");
    assert.deepEqual(citedSources("a [2][1] b [2, 3] c [0] [9] [x]", 3), [1, 2, 3]);
});

test("without the model the sources are still there, and it is not called again and again", async () => {
    let calls = 0;
    const down: ChatModel = { name: "down", check: async () => {}, async *write() { calls++; throw new Error("refused"); } };
    const breaker = new CircuitBreaker({ failures: 2, cooldownMs: 1000 });
    for (let i = 0; i < 4; i++) {
        const { events, done, failures } = await run(down, { breaker });
        assert.deepEqual([events[0]?.type, done?.status, failures.length], ["sources", "search_only", 1]);
    }
    assert.equal(calls, 2);
    assert.equal((await run(says("Half [1]", new Error("gone")))).done?.status, "interrupted");
});

test("without papers the model is not asked", async () => {
    const { done, failures } = await run(says(new Error("must not be called")), { papers: { texts: [], strategy: "hybrid" } });
    assert.deepEqual([done?.status, failures.length], ["no_answer", 0]);
});

test("the texts are numbered like the sources, and a passage says where it is from", () => {
    const [, user] = chatMessages("Why?", found.texts);
    assert.match(user?.content ?? "", /\[1\] Text of a\.\n\n\[2\] Section 4\.2, Results, in "Title b":\nText of b\.\n\nQuestion: Why\?$/);
});

test("Ollama's lines are read whole, and its errors stop the answer", async () => {
    const lines = '{"message":{"content":"né"}}\n{"message":{"content":" b"}}\n{"done":true}\n';
    const server = createServer((req, res) => {
        if (req.url !== "/ok/api/chat") return void res.writeHead(404).end();
        const bytes = Buffer.from(lines);
        // Cut inside a letter and inside a line.
        const cut = bytes.indexOf(0xc3) + 1;
        res.write(bytes.subarray(0, cut));
        setTimeout(() => res.end(bytes.subarray(cut)), 20);
    }).listen(0, "127.0.0.1");
    await once(server, "listening");
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const read = async (path: string) => {
        let text = "";
        for await (const piece of createOllamaModel("m", url + path).write([], new AbortController().signal)) text += piece;
        return text;
    };
    try {
        assert.equal(await read("/ok"), "né b");
        await assert.rejects(read("/missing"), /404/);
    } finally {
        server.close();
    }
});
