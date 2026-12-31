import assert from "node:assert/strict";
import { test } from "node:test";

import { byPaper, type ChatEvent, pieces, readEvents } from "../src/lib/chat.ts";

test("events are read whole, however the network cuts them", async () => {
    const sent = 'event: text\ndata: {"text":"né\\n\\n[1]"}\n\nevent: done\ndata: {"status":"answered","cited":[1],"model":"m","searchMs":4,"ms":9}\n\n';
    const bytes = new TextEncoder().encode(sent);
    for (const size of [1, 7, bytes.length]) {
        const body = new ReadableStream<Uint8Array>({
            start(controller) {
                for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
                controller.close();
            },
        });
        const events: ChatEvent[] = [];
        for await (const event of readEvents(body)) events.push(event);
        assert.deepEqual(events, [{ type: "text", text: "né\n\n[1]" }, { type: "done", status: "answered", cited: [1], model: "m", searchMs: 4, ms: 9 }]);
    }
});

test("only numbers of real sources become links", () => {
    assert.deepEqual(pieces("Blue [2][1, 3].", 3), [{ text: "Blue " }, { cite: 2 }, { cite: 1 }, { cite: 3 }, { text: "." }]);
    assert.deepEqual(pieces("Blue [9] [x", 3), [{ text: "Blue " }, { text: "[9]" }, { text: " [x" }]);
});

test("the texts of one paper are shown together, with their own numbers", () => {
    const source = (arxivId: string, number: number) => ({ arxivId, number, url: "", title: "", authors: [], publishedDate: "", categories: [] });
    assert.deepEqual(byPaper([source("a", 1), source("a", 2), source("b", 3)]).map((texts) => texts.map(({ number }) => number)), [[1, 2], [3]]);
});
