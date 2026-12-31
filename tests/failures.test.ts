/** What a client gets when the database or the ML service fails. */
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { ACTIVE_MODEL_SQL, CHUNKS_VERSION_SQL, COUNT_DOCUMENTS_SQL, ML_BREAKER_FAILURES, SELECT_CHUNKS_SQL } from "@/constants";
import { CircuitBreaker, CircuitOpenError, isDatabaseUnavailable } from "@/helpers";

process.env.POSTGRES_PASSWORD ??= "unused";
const { buildServer } = await import("@/app");
const { pool } = await import("@/services/database");
const { createLogger } = await import("@/services/logger");

afterEach(() => mock.restoreAll());

const fail = (message: string, code?: string) => Object.assign(new Error(message), code ? { code } : {});

function breaker() {
    const clock = { now: 0 };
    const circuit = new CircuitBreaker({
        failures: 2,
        cooldownMs: 100,
        now: () => clock.now,
        isOutage: (err) => (err as Error).message !== "bad input",
    });
    const calls = { made: 0 };
    const call = (error?: string) =>
        circuit.run(async () => {
            calls.made++;
            if (error) throw new Error(error);
            return "ok";
        });
    return { clock, calls, call };
}

test("the breaker skips calls after repeated outages, then lets one try again", async () => {
    const { clock, calls, call } = breaker();
    for (let i = 0; i < 2; i++) await assert.rejects(call("down"), /down/);
    await assert.rejects(call(), CircuitOpenError);
    assert.equal(calls.made, 2);

    clock.now = 100; // the trial fails: another cooldown
    await assert.rejects(call("down"), /down/);
    await assert.rejects(call(), CircuitOpenError);

    clock.now = 200; // the trial works: closed again, and the others were skipped meanwhile
    const [trial, other] = await Promise.allSettled([call(), call()]);
    assert.deepEqual([trial.status, other.status], ["fulfilled", "rejected"]);
    assert.equal(await call(), "ok");
});

test("the breaker ignores errors that are not outages and separate failures", async () => {
    const { call } = breaker();
    for (let i = 0; i < 5; i++) await assert.rejects(call("bad input"), /bad input/);
    await assert.rejects(call("down"), /down/);
    assert.equal(await call(), "ok");
    await assert.rejects(call("down"), /down/);
    assert.equal(await call(), "ok");
});

test("only connection problems count as an unavailable database", () => {
    for (const err of [
        fail("connect ECONNREFUSED", "ECONNREFUSED"),
        fail("the database system is starting up", "57P03"),
        fail("sorry, too many clients already", "53300"),
        fail("Connection terminated due to connection timeout"),
        fail("Connection terminated unexpectedly"),
    ]) assert.equal(isDatabaseUnavailable(err), true, err.message);
    for (const err of [fail("syntax error", "42601"), fail("password authentication failed", "28P01"), fail("x"), "x"]) {
        assert.equal(isDatabaseUnavailable(err), false);
    }
});

/** `dbError` fails every query, `vectorError` only the vector search. `ml` is an HTTP status or "down". */
async function setup({ dbError, vectorError, ml = 200 }: { dbError?: Error; vectorError?: Error; ml?: number | "down" } = {}) {
    const lines: string[] = [];
    const released: unknown[] = [];
    const calls = { ml: 0 };
    let broken = false;
    const query = async (sql: string) => {
        if (dbError) throw dbError;
        if (broken) throw fail("Client has encountered a connection error and is not queryable");
        if (sql.includes("<=>") && vectorError) {
            broken = true;
            throw vectorError;
        }
        if (sql === COUNT_DOCUMENTS_SQL) return { rows: [{ papers: 1 }] };
        if (sql === ACTIVE_MODEL_SQL) return { rows: [{ model: "m@1", dimensions: 2 }] };
        if (sql === CHUNKS_VERSION_SQL) return { rows: [{ version: "1:1" }] };
        if (sql === SELECT_CHUNKS_SQL) return { rows: [{ chunkId: "1", arxivId: "a", title: "A", content: "topic", authors: ["N"], authorWords: ["n"], categories: [], publishedDate: "2026-01-01" }] };
        return { rows: [] };
    };
    mock.method(pool, "query", query as never);
    mock.method(pool, "connect", (async () => ({ query, release: (err: unknown) => released.push(err) })) as never);
    mock.method(globalThis, "fetch", async () => {
        calls.ml++;
        if (ml === "down") throw new Error("timeout");
        return Response.json({ model: "m@1", embeddings: [[1, 0]] }, { status: ml });
    });
    const app = await buildServer(createLogger({ write: (line) => void lines.push(line) }));
    return { app, lines, calls, released };
}

test("a database outage is a 503 without internal details, which are in the log", async () => {
    const { app, lines } = await setup({ dbError: fail("connect ECONNREFUSED 10.0.0.5:5432", "ECONNREFUSED") });
    for (const url of ["/search?q=topic", "/search/keyword?q=topic", "/search/vector?q=topic"]) {
        const res = await app.inject(url);
        assert.equal(res.statusCode, 503, url);
        assert.equal(res.headers["retry-after"], "5");
        assert.doesNotMatch(res.body, /10\.0\.0\.5|ECONN/);
    }
    assert.match(lines.join(""), /10\.0\.0\.5/);
});

test("each part says whether it works, also when another one is down", async () => {
    const parts = async (options: Parameters<typeof setup>[0]) => {
        const { app } = await setup(options);
        const res = await app.inject("/health/parts");
        assert.equal(res.statusCode, 200);
        assert.doesNotMatch(res.body, /10\.0\.0\.5|localhost/);
        const { papers, database, embedding, chat, adding } = res.json();
        return [papers, database.works, embedding.works, chat.works, adding.works];
    };
    assert.deepEqual(await parts({ ml: 200 }), [1, true, true, true, false]);
    assert.deepEqual(await parts({ ml: "down" }), [1, true, false, false, false]);
    assert.deepEqual(await parts({ dbError: fail("connect ECONNREFUSED 10.0.0.5:5432", "ECONNREFUSED") }), [null, false, false, true, false]);
});

test("a bug is a 500 without internal details, and a bad request still explains itself", async () => {
    const { app } = await setup({ dbError: fail('column "secret_column" does not exist', "42703") });
    const bug = await app.inject("/search?q=topic");
    assert.equal(bug.statusCode, 500);
    assert.doesNotMatch(bug.body, /secret_column/);
    const bad = await app.inject("/search?q=topic&limit=99");
    assert.equal(bad.statusCode, 400);
    assert.match(bad.json().message, /limit/);
});

test("a connection lost during vector search is a 503, and is dropped from the pool", async () => {
    const { app, released } = await setup({ vectorError: fail("Connection terminated unexpectedly") });
    assert.equal((await app.inject("/search?q=topic")).statusCode, 503);
    assert.ok(released[0] instanceof Error);
});

test("searches stop calling an ML service that is down, and still answer", async () => {
    const { app, calls } = await setup({ ml: "down" });
    for (let i = 0; i < ML_BREAKER_FAILURES + 3; i++) {
        const res = await app.inject("/search?q=topic");
        assert.deepEqual([res.statusCode, res.json().strategy, res.json().results.length], [200, "bm25", 1]);
    }
    assert.equal(calls.ml, ML_BREAKER_FAILURES);
});

test("a 4xx from the ML service does not stop the calls", async () => {
    for (const ml of [422, 429]) {
        const { app, calls } = await setup({ ml });
        for (let i = 0; i < 5; i++) {
            const res = await app.inject("/search?q=topic");
            assert.deepEqual([res.statusCode, res.json().strategy], [200, "bm25"]);
        }
        assert.equal(calls.ml, 5, String(ml));
        mock.restoreAll();
    }
});

test("a very long search text is refused before any work", async () => {
    const { app, calls } = await setup();
    for (const path of ["/search", "/search/keyword", "/search/vector"]) {
        assert.equal((await app.inject(`${path}?q=${"a".repeat(501)}`)).statusCode, 400, path);
    }
    assert.equal(calls.ml, 0);
    assert.equal((await app.inject(`/search?q=${"a".repeat(500)}`)).statusCode, 200);
});
