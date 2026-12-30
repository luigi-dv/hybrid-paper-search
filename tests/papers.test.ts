/** Adding a paper by link: the reference, the route, and the check with arXiv. */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { REMOVE_SUBMISSION_SQL, SUBMISSION_STATUS_SQL, SUBMISSIONS_PER_MINUTE, SUBMIT_SQL } from "@/constants";
import { parseArxivId } from "@/helpers";
import { lookUp } from "@/ingest/lookup";
import type { Queue } from "@/ingest/queue";
import type { Paper } from "@/types";

process.env.POSTGRES_PASSWORD ??= "unused";
process.env.ARXIV_DELAY_MS = "1";
const { buildServer } = await import("@/app");
const { pool } = await import("@/services/database");
const { createLogger } = await import("@/services/logger");
const { ArxivError, fetchPapersById, isArxivUnavailable } = await import("@/services/papers");

afterEach(() => mock.restoreAll());

test("finds the id in every way people write it", () => {
    for (const source of [
        "1706.03762", " arXiv:1706.03762v7 ", "https://arxiv.org/abs/1706.03762", "http://www.arxiv.org/pdf/1706.03762v2.pdf",
        "arxiv.org/html/1706.03762v7#S3", "https://export.arxiv.org/abs/1706.03762?context=cs",
        "10.48550/arXiv.1706.03762", "https://doi.org/10.48550/arXiv.1706.03762",
    ]) assert.equal(parseArxivId(source), "1706.03762", source);
    assert.equal(parseArxivId("https://arxiv.org/abs/hep-th/9901001v3"), "hep-th/9901001");
    assert.equal(parseArxivId("math.GT/0309136"), "math/0309136");
});

test("refuses anything else, and other sites above all", () => {
    for (const source of [
        "", "attention is all you need", "1713.03762", "https://evil.example/abs/1706.03762",
        "https://arxiv.org.evil.example/abs/1706.03762", "https://evil.example/?u=arxiv.org/abs/1706.03762",
        "http://169.254.169.254/latest", "1706.03762,1706.03763", "1706.03762\n1706.03763",
    ]) assert.equal(parseArxivId(source), undefined, source);
});

/** `rows` is the submissions table, `documents` the stored papers. */
const state = { rows: new Map<string, string>(), documents: new Set<string>(), sent: [] as string[], queueUp: true };
beforeEach(() => {
    Object.assign(state, { rows: new Map(), documents: new Set(["2511.00001"]), sent: [], queueUp: true });
    mock.method(pool, "query", (async (sql: string, [id]: string[] = []) => {
        if (id === undefined) return { rows: [] };
        if (sql === SUBMISSION_STATUS_SQL) {
            const status = state.documents.has(id) ? "ready" : state.rows.get(id);
            return { rows: status ? [{ status }] : [] };
        }
        if (sql === SUBMIT_SQL) {
            if (state.rows.has(id)) return { rowCount: 0 };
            state.rows.set(id, "queued");
            return { rowCount: 1 };
        }
        if (sql === REMOVE_SUBMISSION_SQL) state.rows.delete(id);
        return { rows: [] };
    }) as never);
});

async function api(withQueue = true) {
    const queue = {
        send: async (bodies: string[]) => {
            if (!state.queueUp) throw new Error("queue down");
            state.sent.push(...bodies);
        },
    } as Queue;
    const app = await buildServer(createLogger({ write() {} }), withQueue ? queue : undefined);
    return async (method: "GET" | "POST", source: string) => {
        const res = await app.inject(method === "POST"
            ? { method, url: "/papers", payload: { source } }
            : { method, url: "/papers/status", query: { source } });
        return [res.statusCode, res.json().status ?? res.json().message];
    };
}

test("a new paper is queued once, however often it is asked for", async () => {
    const ask = await api();
    assert.deepEqual(await ask("POST", "https://arxiv.org/abs/1706.03762"), [202, "queued"]);
    assert.deepEqual(await ask("POST", "arXiv:1706.03762v7"), [202, "queued"]);
    assert.deepEqual(state.sent, ["1706.03762"]);
    assert.deepEqual(await ask("GET", "1706.03762"), [200, "queued"]);
});

test("a stored paper is ready, a missing one is not asked for again, a bad link is refused", async () => {
    const ask = await api();
    state.rows.set("2511.99999", "not_found");
    assert.deepEqual(await ask("POST", "2511.00001"), [200, "ready"]);
    assert.deepEqual(await ask("POST", "2511.99999"), [200, "not_found"]);
    assert.equal((await ask("POST", "https://evil.example/1706.03762"))[0], 400);
    assert.equal((await ask("GET", "2511.00002"))[0], 404);
    assert.deepEqual(state.sent, []);
});

test("when the queue is down the user can try again, and is not told that it worked", async () => {
    const ask = await api();
    state.queueUp = false;
    assert.equal((await ask("POST", "1706.03762"))[0], 503);
    state.queueUp = true;
    assert.deepEqual(await ask("POST", "1706.03762"), [202, "queued"]);
    assert.equal((await (await api(false))("POST", "1706.03763"))[0], 503);
});

test("one address cannot flood the queue", async () => {
    const ask = await api();
    for (let i = 0; i < SUBMISSIONS_PER_MINUTE; i++) assert.equal((await ask("POST", `2511.0010${i}`))[0], 202);
    assert.equal((await ask("POST", "2511.00200"))[0], 429);
    assert.equal((await ask("GET", "2511.00100"))[0], 200); // only adding is limited
});

test("the address comes from our load balancer, not from what the caller claims", async () => {
    const seen = async (hops: number) => {
        const app = await buildServer(createLogger({ write() {} }), undefined, hops);
        app.get("/ip", async (request) => ({ ip: request.ip }));
        // The caller sent "1.1.1.1". The load balancer added the real address after it.
        const res = await app.inject({ url: "/ip", headers: { "x-forwarded-for": "1.1.1.1, 2.2.2.2" } });
        return res.json().ip;
    };
    assert.equal(await seen(1), "2.2.2.2");
    assert.equal(await seen(0), "127.0.0.1");
});

test("papers that exist go to the workers, the others are marked", async () => {
    const paper = { arxivId: "1706.03762" } as Paper;
    const calls: unknown[] = [];
    const result = await lookUp(["1706.03762", "2511.99999", "1706.03762"], {
        find: async (ids) => { calls.push(ids); return [paper]; },
        publish: async (papers) => { calls.push(papers); },
        markNotFound: async (ids) => { calls.push(ids); },
    });
    assert.deepEqual(calls, [["1706.03762", "2511.99999"], [paper], ["2511.99999"]]);
    assert.deepEqual(result, { found: 1, missing: 1 });
});

test("an arXiv error is never read as 'this paper does not exist'", async () => {
    const answer = (status: number, body: string) =>
        mock.method(globalThis, "fetch", async () => new Response(body, { status }));
    answer(200, "<feed><title>none</title></feed>");
    assert.deepEqual(await fetchPapersById(["2511.99999"]), []);

    for (const [status, body] of [[200, "Rate exceeded."], [429, ""], [503, "<html></html>"]] as const) {
        answer(status, body);
        await assert.rejects(fetchPapersById(["1706.03762"]), isArxivUnavailable);
    }
    assert.ok(!isArxivUnavailable(new ArxivError(400)));
});
