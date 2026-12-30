/** Logs, request ids and health checks on the full app, with a fake database and ML service. */
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { ACTIVE_MODEL_SQL, CHUNKS_VERSION_SQL, SELECT_CHUNKS_SQL } from "@/constants";

process.env.POSTGRES_PASSWORD ??= "unused"; // the pool is created on import but never connects
const { buildServer } = await import("@/app");
const { pool } = await import("@/services/database");
const { createLogger } = await import("@/services/logger");

afterEach(() => mock.restoreAll());

async function setup({ database = true, ml = 200, active = "m@1" } = {}) {
    const lines: Record<string, any>[] = [];
    const sentIds: (string | null)[] = [];
    const query = async (sql: string) => {
        if (!database) throw new Error("connection refused");
        if (sql === ACTIVE_MODEL_SQL) return { rows: [{ model: active, dimensions: 2 }] };
        if (sql === CHUNKS_VERSION_SQL) return { rows: [{ version: "1:1" }] };
        if (sql === SELECT_CHUNKS_SQL) {
            return { rows: [{ chunkId: "1", arxivId: "a", title: "A", content: "secret topic", authors: ["N"], authorWords: ["n"], categories: [], publishedDate: "2026-01-01" }] };
        }
        return { rows: [] };
    };
    mock.method(pool, "query", query as never);
    mock.method(pool, "connect", (async () => ({ query, release() {} })) as never);
    mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
        sentIds.push(new Headers(init.headers).get("x-request-id"));
        return Response.json(ml === 200 ? { model: "m@1", embeddings: [[1, 0]] } : { input: "secret" }, { status: ml });
    });
    const app = await buildServer(createLogger({ write: (line) => void lines.push(JSON.parse(line)) }));
    return { app, lines, sentIds };
}

test("one id is in the response, in every line and in the call to the ML service", async () => {
    const { app, lines, sentIds } = await setup();
    const res = await app.inject({ url: "/search?q=secret", headers: { "x-request-id": "abc-1" } });
    assert.equal(res.statusCode, 200);
    assert.equal(res.headers["x-request-id"], "abc-1");
    assert.deepEqual(sentIds, ["abc-1"]);
    assert.deepEqual(lines.map((l) => l.msg), ["search completed", "request completed"]);
    assert.ok(lines.every((l) => l.requestId === "abc-1" && l.service === "hps-api"));
    assert.deepEqual(Object.keys(lines[0]?.stagesMs), ["index", "bm25", "embed", "vector"]);
    assert.equal(lines[1]?.path, "/search");
    assert.equal("timings" in res.json(), false);
});

test("an id that is not safe to log is replaced", async () => {
    const { app } = await setup();
    for (const id of ['a"b', "x".repeat(65), ""]) {
        const res = await app.inject({ url: "/health/live", headers: { "x-request-id": id } });
        assert.match(String(res.headers["x-request-id"]), /^[0-9a-f-]{36}$/);
    }
});

test("the search text is never logged", async () => {
    for (const [url, options] of [
        ["/search?q=secret", {}],
        ["/search?q=secret", { ml: 422 }],
        ["/search?q=secret", { database: false }],
        ["/search?q=secret&limit=99", {}],
        ["/nothing?q=secret", {}],
    ] as const) {
        const { app, lines } = await setup(options);
        await app.inject(url);
        assert.ok(lines.length > 0, url);
        assert.doesNotMatch(JSON.stringify(lines), /secret/, url);
        mock.restoreAll();
    }
});

test("ready is 503 only without the database, and live never checks it", async () => {
    for (const [options, code, status] of [
        [{}, 200, "ok"],
        [{ ml: 500 }, 200, "degraded"],
        [{ active: "m@2" }, 200, "degraded"], // vectors of another model version
        [{ database: false }, 503, "unavailable"],
    ] as const) {
        const { app } = await setup(options);
        const ready = await app.inject("/health/ready");
        assert.deepEqual([ready.statusCode, ready.json().status], [code, status]);
        assert.equal((await app.inject("/health/live")).statusCode, 200);
        mock.restoreAll();
    }
});

test("ready answers when the database hangs", async () => {
    const { app } = await setup();
    mock.method(pool, "query", (() => new Promise(() => {})) as never);
    assert.equal((await app.inject("/health/ready")).statusCode, 503);
});

test("passing health checks are not logged", async () => {
    const { app, lines } = await setup();
    await app.inject("/health/live");
    await app.inject("/health/ready");
    assert.deepEqual(lines, []);
});
