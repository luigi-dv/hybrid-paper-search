/** The search routes with a fake database and a fake ML service. */
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import Fastify from "fastify";
import type pg from "pg";

import {
    ACTIVE_MODEL_SQL, CHUNKS_VERSION_SQL, FILTERED_CHUNKS_SQL, nearestFilteredSql, nearestPassagesSql, nearestSql,
    searchVectorSql, SELECT_CHUNKS_SQL, SELECT_PASSAGES_SQL,
} from "@/constants";
import { findTexts } from "@/chat/find";
import { nameWords } from "@/helpers";
import { enginePlugin } from "@/plugins/engine";
import { chatRoutes } from "@/routes/chat";
import { searchRoutes } from "@/routes/search";
import { sentencesRoutes } from "@/routes/sentences";
import { suggestRoutes } from "@/routes/suggest";
import type { ChatModel } from "@/services/chat";

const meta = (authors: string[], category: string, year: number) =>
    ({ authors, authorWords: nameWords(authors), categories: [category], publishedDate: `${year}-06-01` });
const chunks = [
    { chunkId: "10", arxivId: "a", title: "A", content: "dense retrieval with vectors", ...meta(["Kurt Gödel"], "cs.IR", 2024) },
    { chunkId: "11", arxivId: "b", title: "B", content: "keyword retrieval", ...meta(["Maria Silva", "Wei Chen"], "cs.CL", 2025) },
    { chunkId: "12", arxivId: "c", title: "C", content: "cooking pasta", ...meta(["Rose Miller"], "cs.CL", 2026) },
];

afterEach(() => mock.restoreAll());

/** `ml` answers per path; a missing path means the ML service is down. */
async function setup(ml: Record<string, object>) {
    const db = {
        version: "3:12", chunks, builds: 0, allowed: [] as string[],
        active: "m@1", texts: {} as Record<string, string>, passages: [] as { passageId: string; chunkId: string; score: number }[], queries: [] as { sql: string; params: unknown[] }[],
    };
    const query = async (sql: string, params: unknown[] = []) => {
        db.queries.push({ sql, params });
        if (sql === FILTERED_CHUNKS_SQL) return { rows: db.allowed.map((chunkId) => ({ chunkId })) };
        if (sql === CHUNKS_VERSION_SQL) return { rows: [{ version: db.version }] };
        if (sql === ACTIVE_MODEL_SQL) return { rows: [{ ...model1, model: db.active }] };
        if (sql === SELECT_CHUNKS_SQL) {
            db.builds++;
            return { rows: db.chunks };
        }
        if (sql === nearestPassagesSql(model1) || sql === nearestPassagesSql(model1, true)) return { rows: db.passages };
        if (sql === SELECT_PASSAGES_SQL) {
            return { rows: (params[0] as string[]).map((passageId) => ({ passageId, arxivId: db.passages.find((p) => p.passageId === passageId)?.chunkId === "11" ? "b" : "c", label: "Section 2", heading: "Results", text: db.texts[passageId] ?? `text ${passageId}`, url: "https://arxiv.org/html/av1#S2", license: "CC BY 4.0" })) };
        }
        // Vector search prefers c, and also finds a chunk the index does not know.
        const rows = [["12", 0.9], ["99", 0.8], ["10", 0.5]].map(([chunkId, score]) => ({ chunkId, score }));
        if (sql === NEAREST_FILTERED_SQL) return { rows: rows.filter((row) => db.allowed.includes(String(row.chunkId))) };
        return { rows: sql === NEAREST_SQL ? rows : [] };
    };
    mock.method(globalThis, "fetch", async (url: string) => {
        const body = ml[new URL(url).pathname];
        if (body === undefined) throw new Error("connection refused");
        return Response.json(body);
    });
    const app = Fastify();
    app.decorate("db", { query, connect: async () => ({ query, release() {} }) } as unknown as pg.Pool);
    await app.register(enginePlugin);
    await app.register(searchRoutes, { prefix: "/search" });
    await app.register(sentencesRoutes, { prefix: "/search" });
    await app.register(suggestRoutes, { prefix: "/suggest" });
    const get = async (url: string) => {
        const res = await app.inject(url);
        return { status: res.statusCode, body: res.json(), timing: String(res.headers["server-timing"]) };
    };
    const find = (question: string) => findTexts(app.db, app.engine, question, {}, () => {});
    const model: ChatModel = { name: "fake", check: async () => {}, async *write() { yield "Yes [1]."; } };
    await app.register(chatRoutes(model), { prefix: "/chat" });
    /** The papers that an answer may use. */
    const ask = async (payload: object) => {
        const res = await app.inject({ method: "POST", url: "/chat", payload });
        const sources = /^event: sources\ndata: (.*)$/m.exec(res.body)?.[1] ?? '{"sources":[]}';
        return { status: res.statusCode, papers: (JSON.parse(sources).sources as { arxivId: string }[]).map(({ arxivId }) => arxivId) };
    };
    const closest = async (payload: object) => {
        const res = await app.inject({ method: "POST", url: "/search/sentences", payload });
        return { status: res.statusCode, body: res.json() };
    };
    return { db, get, find, ask, closest };
}

const model1 = { model: "m@1", dimensions: 2 };
const NEAREST_SQL = nearestSql(model1), NEAREST_FILTERED_SQL = nearestFilteredSql(model1);
const ids = (body: { results: { arxivId: string }[] }) => body.results.map((r) => r.arxivId);
const embedding = { "/embed": { model: "m@1", embeddings: [[1, 0]] } };

test("hybrid merges both rankings and skips unknown chunks", async () => {
    const { get } = await setup(embedding);
    const { status, body, timing } = await get("/search?q=keyword%20retrieval");
    assert.equal(status, 200);
    assert.match(timing, /^index;dur=[\d.]+, bm25;dur=[\d.]+, embed;dur=[\d.]+, vector;dur=[\d.]+$/);
    assert.equal(body.strategy, "hybrid");
    assert.equal(body.reranked, false);
    // c: 0.6 * 1 from vectors. b: 0.4 * 1 from BM25. a: last in both lists.
    assert.deepEqual(ids(body), ["c", "b", "a"]);
});

test("without the ML service the answer is BM25 only", async () => {
    const { get } = await setup({});
    const { status, body } = await get("/search?q=keyword%20retrieval&rerank=true");
    assert.equal(status, 200);
    assert.deepEqual([body.strategy, body.reranked], ["bm25", false]);
    assert.deepEqual(ids(body), ["b", "a"]);
});

test("rerank=true uses the new order", async () => {
    const { get } = await setup({ ...embedding, "/rerank": { scores: [0.1, 0.2, 0.9] } });
    const { body } = await get("/search?q=keyword%20retrieval&rerank=true&limit=2");
    assert.equal(body.reranked, true);
    assert.deepEqual(ids(body), ["a", "b"]);
    assert.equal(body.results[0].score, 0.9);
});

test("a reranker with the wrong number of scores is ignored", async () => {
    const { get } = await setup({ ...embedding, "/rerank": { scores: [0.1] } });
    const { body } = await get("/search?q=keyword%20retrieval&rerank=true");
    assert.equal(body.reranked, false);
    assert.deepEqual(ids(body), ["c", "b", "a"]);
});

test("the index is built once, and again when papers change", async () => {
    const { db, get } = await setup({});
    await Promise.all([get("/search?q=pasta"), get("/search?q=pasta")]);
    assert.equal(db.builds, 1);
    db.chunks = [...chunks, { chunkId: "13", arxivId: "d", title: "D", content: "pasta sauce", ...meta(["Ana Sol"], "cs.CL", 2026) }];
    db.version = "4:13";
    assert.deepEqual(ids((await get("/search?q=sauce")).body), ["d"]);
    assert.equal(db.builds, 2);
});

test("invalid parameters get a 400", async () => {
    const { get } = await setup(embedding);
    for (const url of ["/search", "/search?q=", "/search?q=a&limit=51", "/search?q=a&rerank=maybe"]) {
        assert.equal((await get(url)).status, 400, url);
    }
});

test("/search/vector answers 503 when the ML service is down", async () => {
    const { get } = await setup({});
    assert.equal((await get("/search/vector?q=a")).status, 503);
});

test("a paper that is named by id, link or author comes first", async () => {
    const { get } = await setup(embedding); // vectors prefer c
    for (const q of ["Kurt Godel", "GÖDEL", "godel kurt"]) {
        assert.equal(ids((await get(`/search?q=${encodeURIComponent(q)}`)).body)[0], "a", q);
    }
    const { body } = await get("/search?q=Wei%20Chen");
    assert.equal(ids(body)[0], "b");
    assert.deepEqual(body.results[0].authors, ["Maria Silva", "Wei Chen"]);
    const scores = body.results.map((r: { score: number }) => r.score);
    assert.deepEqual(scores, [...scores].sort((x, y) => y - x));
});

test("an arXiv id or link finds exactly that paper first", async () => {
    const { db, get } = await setup(embedding);
    db.chunks = [...chunks, { ...chunks[1]!, chunkId: "14", arxivId: "1706.03762" }];
    for (const q of ["1706.03762", "https://arxiv.org/abs/1706.03762v7"]) {
        assert.equal(ids((await get(`/search?q=${encodeURIComponent(q)}`)).body)[0], "1706.03762", q);
    }
});

test("words of two different authors, or a name that is also a normal word, are not a name", async () => {
    const { db, get } = await setup(embedding);
    const first = async (q: string) => ids((await get(`/search?q=${encodeURIComponent(q)}`)).body)[0];
    assert.equal(await first("Maria Chen"), "c"); // no such author, so the normal order
    db.chunks = [...chunks, { ...chunks[2]!, chunkId: "15", arxivId: "e", ...meta(["Rose Keyword"], "cs.CL", 2026) }];
    db.version = "4:15";
    assert.notEqual(await first("keyword"), "e"); // b uses it as a normal word
    assert.equal(await first("Rose Keyword"), "e");
});

test("filters limit both halves of the search, also for a named author", async () => {
    const { db, get } = await setup(embedding);
    db.allowed = ["10", "11"];
    const { body } = await get("/search?q=retrieval&category=cs.IR&author=G%C3%B6del&yearFrom=2020&yearTo=2025");
    assert.deepEqual(ids(body).sort(), ["a", "b"]);
    const params = ["cs.IR", ["godel"], "2020-01-01", "2025-12-31", ["Kurt Gödel"]];
    assert.deepEqual(db.queries.find((x) => x.sql === FILTERED_CHUNKS_SQL)?.params, params);
    assert.deepEqual(db.queries.find((x) => x.sql === NEAREST_FILTERED_SQL)?.params.slice(0, 5), params);

    db.allowed = ["12"];
    assert.deepEqual(ids((await get("/search?q=Kurt%20Godel&category=cs.CL")).body), ["c"]);
    db.allowed = [];
    assert.deepEqual((await get("/search?q=retrieval&category=math.GT")).body.results, []);
});

test("an author filter means one person, by some words or by the whole name", async () => {
    const { db, get } = await setup(embedding);
    db.chunks = [...chunks, { ...chunks[0]!, chunkId: "16", arxivId: "f", ...meta(["Wei Ming Chen", "KURT GODEL"], "cs.IR", 2026) }];
    const names = async (filter: string) => {
        db.queries = [];
        await get(`/search?q=retrieval&${filter}`);
        return (db.queries.find((x) => x.sql === FILTERED_CHUNKS_SQL)?.params[4] as string[]).sort();
    };
    assert.deepEqual(await names("author=Maria%20Chen"), []); // Maria Silva and Wei Chen wrote one together
    assert.deepEqual(await names("author=chen"), ["Wei Chen", "Wei Ming Chen"]);
    assert.deepEqual(await names("authorName=wei%20chen"), ["Wei Chen"]);
    assert.deepEqual(await names("authorName=Kurt%20G%C3%B6del"), ["KURT GODEL", "Kurt Gödel"]); // every spelling
    assert.deepEqual(await names("authorName=chen"), []);
});

test("filters without words give the newest papers, and need no ML service", async () => {
    const { db, get } = await setup({});
    db.allowed = ["10", "11", "12"];
    const { body } = await get("/search?category=cs.CL&rerank=true&limit=2");
    assert.deepEqual([body.strategy, body.reranked, ids(body)], ["newest", false, ["c", "b"]]);
    assert.equal(db.queries.some(({ sql }) => sql.includes("<=>")), false);
    for (const url of ["/search", "/search?rerank=true", "/search?q=&category=cs.CL"]) assert.equal((await get(url)).status, 400, url);
});

test("authors are suggested from the beginnings of their names", async () => {
    const { db, get } = await setup({}); // needs no ML service
    db.chunks = [
        ...chunks,
        { ...chunks[0]!, chunkId: "17", ...meta(["Li Moe", "Wei Chen", "Wei Chen"], "cs.IR", 2026) },
        { ...chunks[0]!, chunkId: "18", ...meta(["Liam Moe", "Kurt Godel"], "cs.IR", 2026) },
        { ...chunks[0]!, chunkId: "19", ...meta(["Liam Moe"], "cs.IR", 2026) },
    ];
    const suggest = async (q: string) => (await get(`/suggest/authors?q=${encodeURIComponent(q)}`)).body.suggestions;
    assert.deepEqual(await suggest("che w"), [{ name: "Wei Chen", papers: 2 }]);
    assert.deepEqual(await suggest("göd"), [{ name: "Kurt Gödel", papers: 2 }]);
    assert.deepEqual(await suggest("hen"), []);
    assert.deepEqual(await suggest("..."), []);
    // A whole word first, although Liam has more papers.
    assert.deepEqual((await suggest("li")).map((one: { name: string }) => one.name), ["Li Moe", "Liam Moe"]);
    // Nothing typed yet: the authors with the most papers.
    assert.equal((await suggest(""))[0].papers, 2);
    assert.equal((await get("/suggest/authors?q=e&limit=99")).status, 400);
});

test("topics are suggested by code or name", async () => {
    const { db, get } = await setup({});
    const suggest = async (q: string) => (await get(`/suggest/categories?q=${encodeURIComponent(q)}`)).body.suggestions;
    assert.deepEqual(await suggest("retr"), [{ id: "cs.IR", name: "Information Retrieval", papers: 1 }]);
    assert.deepEqual(await suggest("CS.c"), [{ id: "cs.CL", name: "Computation and Language", papers: 2 }]);
    assert.deepEqual((await suggest("")).map((one: { id: string }) => one.id), ["cs.CL", "cs.IR"]);
    assert.deepEqual(await suggest("robotics"), []); // a real topic, but we have no paper about it
    db.version = "4:20";
    db.chunks = [...chunks, { ...chunks[0]!, chunkId: "20", ...meta(["Ana Sol"], "cond-mat.soft", 2026) }];
    assert.deepEqual((await suggest("co")).map((one: { id: string }) => one.id), ["cond-mat.soft", "cs.CL"]); // code, then name
});

test("filters that make no sense are refused", async () => {
    const { get } = await setup(embedding);
    for (const bad of ["category=cs.IR;drop", "author=...", "yearFrom=abc", "yearTo=99999"]) {
        assert.equal((await get(`/search?q=x&${bad}`)).status, 400, bad);
    }
});

test("an answer uses only papers that the filters allow", async () => {
    const { db, ask } = await setup(embedding);
    const question = "keyword retrieval";
    assert.deepEqual((await ask({ question })).papers.sort(), ["a", "b", "c"]);
    db.allowed = ["10"];
    assert.deepEqual(await ask({ question, authorName: "Kurt Gödel", yearFrom: 2024 }), { status: 200, papers: ["a"] });
    assert.deepEqual(db.queries.findLast(({ sql }) => sql === FILTERED_CHUNKS_SQL)?.params, [null, ["kurt", "godel"], "2024-01-01", null, ["Kurt Gödel"]]);
    db.allowed = [];
    assert.deepEqual(await ask({ question, category: "math.GT" }), { status: 200, papers: [] });
    for (const bad of [{ category: "cs.IR;drop" }, { authorName: "..." }, { yearTo: 99999 }]) assert.equal((await ask({ question, ...bad })).status, 400);
    assert.equal((await ask({ category: "cs.IR" })).status, 400); // a tag alone asks nothing
});

test("vectors of another model version are never compared", async () => {
    const { db, get } = await setup(embedding);
    const compared = () => db.queries.some(({ sql }) => sql.includes("<=>"));
    db.active = "m@2";
    const { status, body } = await get("/search?q=keyword%20retrieval");
    assert.deepEqual([status, body.strategy, ids(body)], [200, "bm25", ["b", "a"]]);
    assert.equal((await get("/search/vector?q=x")).status, 503);
    assert.equal(compared(), false);

    db.active = "m@1"; // fits again, without a restart
    assert.equal((await get("/search?q=keyword%20retrieval")).body.strategy, "hybrid");
    assert.equal((await get("/search/vector?q=x")).status, 200);
    assert.ok(db.queries.some(({ sql }) => sql === searchVectorSql(model1)));
});

test("a paper is found by its full text, and says where", async () => {
    const { db, get } = await setup(embedding);
    // Best first, as in the database. The second passage of b and the one of c are not nearer than what we have.
    db.passages = [["7", "11", 0.95], ["8", "11", 0.94], ["9", "12", 0.1]].map(([passageId, chunkId, score]) =>
        ({ passageId: String(passageId), chunkId: String(chunkId), score: Number(score) }));
    const { body, timing } = await get("/search?q=keyword%20retrieval");
    assert.deepEqual(ids(body), ["b", "c", "a"]);
    assert.deepEqual(body.results.map((r: { passage?: object }) => r.passage), [
        { id: "7", label: "Section 2", heading: "Results", text: "text 7", url: "https://arxiv.org/html/av1#S2", license: "CC BY 4.0" }, undefined, undefined,
    ]);
    assert.match(timing, /passages;dur=/);
});

test("an answer gets the nearest passages and the best abstracts, paper by paper", async () => {
    const { db, find } = await setup(embedding);
    db.passages = [["7", "11", 0.95], ["8", "12", 0.94], ["9", "11", 0.1]].map(([passageId, chunkId, score]) =>
        ({ passageId: String(passageId), chunkId: String(chunkId), score: Number(score) }));
    const { texts } = await find("keyword retrieval");
    assert.deepEqual(texts.map(({ arxivId, text }) => [arxivId, text]), [
        ["b", "keyword retrieval"], ["b", "text 7"], ["b", "text 9"], ["c", "cooking pasta"], ["c", "text 8"], ["a", "dense retrieval with vectors"],
    ]);
});

test("without the ML service an answer still gets abstracts", async () => {
    const { db, find } = await setup({});
    db.passages = [{ passageId: "7", chunkId: "11", score: 1 }];
    const { texts, strategy } = await find("keyword retrieval");
    assert.deepEqual([strategy, texts.map(({ arxivId, passage }) => [arxivId, passage])], ["bm25", [["b", undefined], ["a", undefined]]]);
});

test("the closest sentence of each passage is found by its id", async () => {
    const texts = { 7: "The first sentence is here. The second one is closer.", 8: "Only one sentence, so nothing to choose." };
    const { db, closest } = await setup({ "/sentences": { scores: [1, 9] } });
    db.texts = texts;
    const { status, body } = await closest({ q: "closer", passages: ["7", "8"] });
    assert.equal(status, 200);
    assert.deepEqual(body, { sentences: [{ passage: "7", start: 28, end: 53 }] });
    assert.equal(texts[7].slice(28, 53), "The second one is closer.");
});

test("without the ML service no sentence is found, and bad ids are refused", async () => {
    const { db, closest } = await setup({});
    db.texts = { 7: "The first sentence is here. The second one is closer." };
    assert.equal((await closest({ q: "closer", passages: ["7"] })).status, 503);
    for (const body of [{ q: "", passages: ["7"] }, { q: "a", passages: [] }, { q: "a", passages: ["7; DROP"] }, { q: "a", passages: Array(51).fill("7") }]) {
        assert.equal((await closest(body)).status, 400);
    }
    assert.equal((await closest({ q: "a".repeat(9000), passages: ["7"] })).status, 413);
});
