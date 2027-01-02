import assert from "node:assert/strict";
import { test } from "node:test";

import { call, closestSentences, type Fetch, type Paper, Problem, readTimings, search, searchPath } from "../src/lib/api.ts";
import { type Command, createKeyReader, matching } from "../src/lib/commands.ts";
import { answerStages, duration, searchStages } from "../src/lib/stages.ts";

const answers = (body: BodyInit, init?: ResponseInit): Fetch => async () => new Response(body, init);

test("the page address becomes an API address, without empty or unknown parts", () => {
    assert.equal(searchPath(new URLSearchParams("q=")), undefined);
    assert.equal(searchPath(new URLSearchParams("rerank=true&limit=50")), undefined);
    assert.equal(searchPath(new URLSearchParams("q=+&authorName=Wei+Chen")), "/search?authorName=Wei+Chen");
    assert.equal(searchPath(new URLSearchParams("q= a%26b &category=&yearFrom=2020&utm=x&limit=50")), "/search?q=a%26b&yearFrom=2020&limit=50");
});

test("only times that were measured are shown", async () => {
    assert.deepEqual(readTimings("index;dur=0.4, bm25;dur=1.6, embed;dur=20"), { index: 0.4, bm25: 1.6, embed: 20 });
    assert.deepEqual(readTimings(null), {});
    assert.deepEqual(searchStages(readTimings(null), 30), []);
    assert.deepEqual(searchStages({ index: 0.5, bm25: 1.5, embed: 20 }, 30).map(({ name, ms }) => [name, ms]),
        [["Words", 2], ["Embedding", 20], ["Rest", 8]]);
    const found = await search(answers('{"results":[],"strategy":"bm25","reranked":false}', { headers: { "server-timing": "bm25;dur=2" } }), "/search?q=a");
    assert.deepEqual([found.strategy, found.stages], ["bm25", { bm25: 2 }]);
});

test("an answer is timed from the search to the last word", () => {
    const times = (...args: Parameters<typeof answerStages>) => answerStages(...args).map(({ name, ms }) => [name, ms]);
    assert.deepEqual(times(0, undefined, 40), [["Search", 40]]);
    assert.deepEqual(times(40, 0, 900), [["Search", 40], ["Reading", 860]]);
    assert.deepEqual(times(40, 900, 3000), [["Search", 40], ["Reading", 860], ["Writing", 2100]]);
    assert.deepEqual([0.42, 9.96, 41.2, 3400].map(duration), ["0.4 ms", "10.0 ms", "41 ms", "3.4 s"]);
});

test("every failure has words for the reader", async () => {
    const refused = (fetch: Fetch, message: RegExp) =>
        assert.rejects(call(fetch, "/search"), (err) => err instanceof Problem && message.test(err.message));
    await refused(async () => { throw new TypeError("fetch failed"); }, /does not answer/);
    await refused(answers("", { status: 429 }), /Wait a minute/);
    await refused(answers('{"message":"querystring/yearFrom must be >= 1900"}', { status: 400 }), /^Use years from 1900 to 2100/);
    await refused(answers("<html>Bad gateway", { status: 502 }), /does not answer/);
});

test("commands are found by any of their words, and by one or two keys", () => {
    const commands: Command[] = [["Search papers", "g s"], ["Stop writing", "s"], ["Add a paper", "g p"]]
        .map(([name = "", keys = ""]) => ({ name, keys, run: () => {} }));
    assert.deepEqual(matching(commands, "paper").map((c) => c.name), ["Search papers", "Add a paper"]);
    assert.deepEqual(matching(commands, "PAPER add").map((c) => c.name), ["Add a paper"]);
    const press = (...keys: [string, number][]) => {
        const read = createKeyReader();
        return keys.map(([key, at]) => read(key, commands, at)?.name);
    };
    assert.deepEqual(press(["g", 0], ["s", 300]), [undefined, "Search papers"]);
    assert.deepEqual(press(["g", 0], ["s", 5000]), [undefined, "Stop writing"]);
    assert.deepEqual(press(["g", 0], ["x", 100], ["s", 200]), [undefined, undefined, "Stop writing"]);
});

test("the closest sentences are asked for by passage, and only when there are some", async () => {
    const paper = (passage?: object) => ({ arxivId: "1", passage }) as unknown as Paper;
    let sent: unknown;
    const fetch: Fetch = async (_, init) => {
        sent = JSON.parse(String(init?.body));
        return new Response('{"sentences":[{"passage":"7","start":3,"end":9}]}');
    };
    assert.deepEqual([...await closestSentences(fetch, "a", [paper({ id: "7" }), paper(), paper({ id: "8" })])], [["7", { start: 3, end: 9 }]]);
    assert.deepEqual(sent, { q: "a", passages: ["7", "8"] });
    const never: Fetch = async () => assert.fail("asked");
    assert.equal((await closestSentences(never, "a", [paper()])).size + (await closestSentences(never, "", [paper({ id: "7" })])).size, 0);
});
