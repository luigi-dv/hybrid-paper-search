/** The counters of the API, and what the monitor makes of them. Nothing real is asked. */
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { test } from "node:test";

import Fastify from "fastify";

import type { Reading } from "@/monitor/probes";
import { type Activity, activityPlugin, isThisMachine } from "@/plugins/activity";

process.env.POSTGRES_PASSWORD ??= "unused"; // the pool is created on import but never connects
const { createWatch, describe } = await import("@/monitor/describe");
const { probe } = await import("@/monitor/probes");
const { buildMonitor } = await import("@/monitor/app");

async function setup() {
    const app = Fastify();
    await app.register(activityPlugin);
    app.get("/search", async (_request, reply) => reply.header("server-timing", "embed;dur=60, vector;dur=2.5").send({}));
    app.get("/broken", async () => { throw new Error("no"); });
    app.get("/health/live", async () => ({}));
    return app;
}

test("the API counts requests, failures and stages, but not health checks", async () => {
    const app = await setup();
    await app.inject("/search?q=secret");
    await app.inject("/search?q=secret");
    await app.inject("/broken");
    await app.inject("/health/live");
    await app.inject("/unknown");
    const res = await app.inject("/activity");
    const { routes, stages } = res.json<Activity>();
    assert.deepEqual(Object.keys(routes), ["/search", "/broken"]);
    assert.deepEqual([routes["/search"]?.finished, routes["/search"]?.active, routes["/search"]?.failed], [2, 0, 0]);
    assert.equal(routes["/broken"]?.failed, 1);
    assert.deepEqual(stages, { embed: { finished: 2, ms: 120 }, vector: { finished: 2, ms: 5 } });
    assert.ok(!res.body.includes("secret"));
});

test("a request that the user leaves is no longer active", async () => {
    const app = await setup();
    app.get("/slow", (_request, reply) => { reply.hijack(); reply.raw.write("first"); });
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    const left = new AbortController();
    await fetch(`${url}/slow`, { signal: left.signal });
    const active = async () => ((await (await fetch(`${url}/activity`)).json()) as Activity).routes["/slow"]?.active;
    assert.equal(await active(), 1);
    left.abort();
    await sleep(50);
    assert.equal(await active(), 0);
    await app.close();
});

test("other machines cannot read the numbers, whatever they claim", async () => {
    const app = await setup();
    const res = await app.inject({ url: "/activity", remoteAddress: "10.0.0.7", headers: { "x-forwarded-for": "127.0.0.1" } });
    assert.equal(res.statusCode, 404);
    assert.deepEqual(["127.0.0.1", "::1", "::ffff:127.0.0.1", "::ffff:10.0.0.7", "127.evil", undefined].map((ip) => isThisMachine(ip)),
        [true, true, true, false, false, false]);
});

const count = (finished: number, ms: number, active = 0, failed = 0) => ({ finished, ms, active, failed });
const idle = { running: 0, waiting: 0, finished: 0 };
const reading = (at: number, more: Partial<Reading> = {}, activity: Partial<Activity> = {}): Reading => ({
    at,
    web: { value: 1 },
    api: { value: { startedAt: "a", memoryMb: 100, routes: {}, stages: {}, ...activity } },
    ml: { value: { query: idle, sentences: idle, rerank: idle, papers: idle } },
    chat: { value: [] },
    database: { value: { connections: 1, busy: 0, programs: [] } },
    emulators: [{ value: 1 }, { value: 1 }],
    stored: { value: { papers: 305, passages: 13_180 } },
    queue: undefined,
    containers: { failed: "off" },
    ...more,
});
const states = (view: ReturnType<typeof describe>) => Object.fromEntries(view.parts.map(({ id, state }) => [id, state]));

test("only what was used since the last reading is working", () => {
    const old = reading(1000, {}, { routes: { "/search": count(5, 500) }, stages: { embed: { finished: 5, ms: 300 } } });
    const now = reading(3000, { ml: { value: { query: { ...idle, finished: 2 }, sentences: idle, rerank: idle, papers: idle } } },
        { routes: { "/search": count(7, 640) }, stages: { embed: { finished: 7, ms: 420 } } });
    const view = describe([old, now]);
    assert.deepEqual(states(view), { web: "ready", api: "working", database: "ready", ml: "working", chat: "ready", queue: "off", workers: "off", aws: "ready" });
    assert.deepEqual(view.used, ["api-ml"]);
    assert.deepEqual(view.requests, [{ name: "Search", active: 0, finished: 2, failed: 0, ms: 70 }]);
    assert.deepEqual(view.stages, [{ name: "Turn the text into a vector", finished: 2, ms: 60 }]);
    assert.equal(view.seconds, 2);

    const later = describe([old, now, { ...now, at: 5000 }]);
    assert.deepEqual([states(later).api, states(later).ml, later.used], ["ready", "ready", []]);
});

test("a restart of the API does not give negative numbers", () => {
    const old = reading(1000, {}, { routes: { "/search": count(50, 5000) } });
    const now = reading(3000, {}, { startedAt: "b", routes: { "/search": count(1, 80) } });
    assert.deepEqual(describe([old, now]).requests, []);
    assert.equal(describe([old, now]).seconds, 0);
});

test("a part that is down is off, one that answers badly is a problem, and the others still show", async () => {
    const refused = await probe(Promise.reject(Object.assign(new Error(), { cause: { code: "ECONNREFUSED" } })));
    const view = describe([reading(1000, { api: refused, ml: await probe(Promise.reject(new Error("answered 503"))) })]);
    assert.deepEqual([states(view).api, states(view).ml, states(view).database], ["off", "problem", "ready"]);
});

test("workers are known by their database connection, for a while", () => {
    const now = reading(100_000);
    assert.equal(states(describe([now], { "hps-worker": 70_000 })).workers, "ready");
    assert.equal(states(describe([now], { "hps-worker": 50_000 })).workers, "off");
});

test("nothing is asked while nobody watches", async () => {
    let asked = 0;
    const watch = createWatch(async () => reading(++asked * 1000), 5, () => {});
    await sleep(30);
    assert.equal(asked, 0);
    const views: number[] = [];
    const leave = watch.join(({ at }) => views.push(at));
    await sleep(60);
    leave();
    assert.ok(views.length > 2);
    await sleep(20);
    const then = asked;
    await sleep(40);
    assert.equal(asked, then);
});

test("the page and its stream", async () => {
    const app = await buildMonitor(async () => reading(1000));
    const url = await app.listen({ port: 0, host: "127.0.0.1" });
    assert.match(await (await fetch(url)).text(), /<h1>Monitor<\/h1>/);
    const res = await fetch(`${url}/events`);
    const { value } = await res.body!.getReader().read();
    assert.equal(JSON.parse(new TextDecoder().decode(value).slice(6)).parts.length, 8);
    await app.close();
});
