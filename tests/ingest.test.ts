/** The ingestion worker with a queue in memory that behaves like SQS: undeleted messages come back. */
import assert from "node:assert/strict";
import { test } from "node:test";

import type pg from "pg";

import {
    ACTIVATE_MODEL_SQL, ACTIVE_MODEL_SQL, HOLD_ACTIVE_MODEL_SQL, INSERT_CHUNK_SQL, INSERT_DOCUMENT_SQL,
    INSERT_VECTOR_SQL, LOCK_MODELS_SQL, MISSING_PASSAGE_VECTORS_SQL, MISSING_VECTORS_SQL, nearestSql,
} from "@/constants";
import { consume } from "@/ingest/consume";
import { parsePaper } from "@/ingest/parsePaper";
import type { Queue, QueueMessage } from "@/ingest/queue";
import { activateModel, ModelMismatchError } from "@/services/embedding/models";
import { createLogger } from "@/services/logger";
import { isMlUnavailable, MlStatusError } from "@/services/ml/postMl";
import { storePapers } from "@/services/papers/store";
import type { Paper } from "@/types";

const paper = (arxivId: string): Paper =>
    ({ arxivId, title: "T", abstract: "A", authors: ["N"], publishedDate: "2026-12-30",
        categories: ["cs.IR"], updatedDate: "2026-12-30", doi: null, journalRef: null });
const outage = new Error("down");

/** Runs the worker until the queue is empty. A message moves to `dead` after 5 tries. */
async function run(bodies: string[], save: (papers: Paper[]) => void, ready: () => boolean = () => true) {
    const stop = new AbortController();
    const dead: string[] = [];
    let log = "";
    let waiting = bodies.map((body, i): QueueMessage => ({ body, receipt: String(i), tries: 0 }));
    const queue: Queue = {
        send: async () => {},
        receive: async () => {
            dead.push(...waiting.filter((m) => m.tries >= 5).map((m) => m.body));
            waiting = waiting.filter((m) => m.tries < 5);
            if (waiting.length === 0) stop.abort();
            for (const m of waiting) m.tries++;
            return waiting.slice(0, 10).map((m) => ({ ...m }));
        },
        remove: async (messages) => {
            const done = new Set(messages.map((m) => m.receipt));
            waiting = waiting.filter((m) => !done.has(m.receipt));
        },
    };
    const stored = new Set<string>();
    const process = async (papers: Paper[]) => {
        save(papers);
        for (const { arxivId } of papers) stored.add(arxivId);
        return {};
    };
    await consume({
        queue, process, parse: parsePaper, nameOf: (p) => p.arxivId, ready: async () => ready(), isOutage: (err) => err === outage,
        log: createLogger({ write: (line) => { log += line; } }), pauseMs: 1,
    }, stop.signal);
    return { dead, stored: [...stored].sort(), log };
}

const bodies = ["a", "b", "c"].map((id) => JSON.stringify(paper(id)));

test("one bad paper ends in the dead-letter queue and the others are saved", async () => {
    const { dead, stored, log } = await run(bodies, (papers) => {
        if (papers.some((p) => p.arxivId === "b")) throw new Error("bad paper");
    });
    assert.deepEqual(stored, ["a", "c"]);
    assert.deepEqual(dead, [bodies[1]]);
    assert.doesNotMatch(log, /work paused/); // a bad paper is not an outage
});

test("an unreadable message does not stop the others", async () => {
    const { dead, stored } = await run(["not json", ...bodies], () => {});
    assert.deepEqual(stored, ["a", "b", "c"]);
    assert.deepEqual(dead, ["not json"]);
});

test("a long outage loses no papers, because the worker stops reading the queue", async () => {
    let checks = 0;
    let failed = false;
    const { dead, stored } = await run(bodies, () => {
        if (!failed) { failed = true; throw outage; }
    }, () => { checks++; return !failed || checks > 20; });
    assert.deepEqual(stored, ["a", "b", "c"]);
    assert.deepEqual(dead, []);
});

test("a message must be a complete paper", () => {
    assert.deepEqual(parsePaper(JSON.stringify({ ...paper("a"), extra: 1 })), paper("a"));
    for (const bad of ["null", "{}", JSON.stringify({ ...paper("a"), abstract: " " }), JSON.stringify({ ...paper("a"), publishedDate: "x" })]) {
        assert.throws(() => parsePaper(bad), /not a complete paper/);
    }
});

test("a paper queued before we kept metadata is still accepted", () => {
    const { arxivId, title, abstract, authors, publishedDate } = paper("a");
    assert.deepEqual(parsePaper(JSON.stringify({ arxivId, title, abstract, authors, publishedDate })),
        { ...paper("a"), categories: [], updatedDate: null });
});

test("only a missing, hanging, starting or busy ML service is an outage", () => {
    assert.ok(isMlUnavailable(new TypeError("fetch failed")));
    assert.ok(isMlUnavailable(new DOMException("late", "TimeoutError")));
    assert.ok(isMlUnavailable(new MlStatusError(503)));
    assert.ok(isMlUnavailable(new MlStatusError(429))); // busy: the paper is fine, so try it again later
    assert.ok(!isMlUnavailable(new MlStatusError(422)));
    assert.ok(!isMlUnavailable(new MlStatusError(500)));
});

test("papers are saved with the active model only, and the first ones choose it", async () => {
    const setup = (active?: string) => {
        const log: string[] = [];
        const query = async (sql: string, params: unknown[] = []) => {
            if (sql === ACTIVATE_MODEL_SQL) active = String(params[0]);
            if (sql === INSERT_VECTOR_SQL) log.push(`vector ${params[1]}`);
            if (sql === ACTIVE_MODEL_SQL || sql === HOLD_ACTIVE_MODEL_SQL) {
                return { rows: active ? [{ model: active, dimensions: 2 }] : [] };
            }
            return { rows: sql === INSERT_DOCUMENT_SQL || sql === INSERT_CHUNK_SQL ? [{ id: "1" }] : [] };
        };
        return { log, db: { query, connect: async () => ({ query, release() {} }) } as unknown as pg.Pool };
    };
    const embed = async () => ({ model: "m@1", embeddings: [[1, 0]] });
    const other = setup("m@2");
    await assert.rejects(storePapers(other.db, [paper("a")], embed), ModelMismatchError);
    assert.deepEqual(other.log, []);
    for (const { db, log } of [setup(), setup("m@1")]) {
        assert.equal(await storePapers(db, [paper("a")], embed), 1);
        assert.deepEqual(log, ["vector m@1"]);
    }
});

test("a model is not active while a chunk or a passage has no vector of it", async () => {
    const run = async (without?: string) => {
        const done: string[] = [];
        const query = async (sql: string) => { done.push(sql); return { rows: sql === without ? [{ id: "1" }] : [] }; };
        return [await activateModel({ query } as unknown as pg.Pool, "m@1"), done.includes(ACTIVATE_MODEL_SQL), done[0]];
    };
    assert.deepEqual(await run(MISSING_VECTORS_SQL), [false, false, LOCK_MODELS_SQL]);
    assert.deepEqual(await run(MISSING_PASSAGE_VECTORS_SQL), [false, false, LOCK_MODELS_SQL]);
    assert.deepEqual(await run(), [true, true, LOCK_MODELS_SQL]);
});

test("the name of a model cannot change the query", () => {
    assert.match(nearestSql({ model: "x'; DROP TABLE chunks; --", dimensions: 2 }), /model = 'x''; DROP TABLE chunks; --'/);
    for (const dimensions of [0, 2001, 1.5]) assert.throws(() => nearestSql({ model: "m", dimensions }), /dimensions/);
});
