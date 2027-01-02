import { request as httpRequest } from "node:http";
import { connect } from "node:net";

import { GetQueueAttributesCommand } from "@aws-sdk/client-sqs";

import { API_PORT, CHAT_URL, EMULATOR_PORTS, ML_URL, MONITOR_SLOW_EVERY_MS, MONITOR_TIMEOUT_MS, WEB_PORT } from "@/constants";
import { impatientClient } from "@/ingest/queue";
import type { Activity } from "@/plugins/activity";
import { pool } from "@/services/database";

/** What a part said. "off" means that nothing is listening, "problem" that it is there but does not answer as it should. */
export type Probe<T> = { value: T } | { failed: "off" | "problem" };

export type MlActivity = Record<"query" | "sentences" | "rerank" | "papers", { running: number; waiting: number; finished: number }>;

/** One look at every part, at one moment. */
export interface Reading {
    at: number;
    web: Probe<unknown>;
    api: Probe<Activity>;
    ml: Probe<MlActivity>;
    /** The chat models in memory now. Ollama drops a model that nobody used for some minutes. */
    chat: Probe<{ name: string; memoryMb: number }[]>;
    /** Connections of all programs but this one, how many of them did something lately, and the programs' names. */
    database: Probe<{ connections: number; busy: number; programs: string[] }>;
    emulators: Probe<unknown>[];
    stored: Probe<{ papers: number; passages: number }>;
    /** Undefined when no queue is set up. */
    queue: Probe<{ waiting: number; taken: number }> | undefined;
    /** Memory in MB of each container of this project, by name. */
    containers: Probe<Record<string, number>>;
}

const CONNECTIONS_SQL = `
    SELECT count(*)::int AS connections,
           (count(*) FILTER (WHERE state = 'active' OR state_change > now() - interval '2 seconds'))::int AS busy,
           coalesce(array_agg(DISTINCT application_name), '{}') AS programs
    FROM pg_stat_activity
    WHERE datname = current_database() AND backend_type = 'client backend' AND application_name <> 'hps-monitor'`;

const STORED_SQL = `
    SELECT (SELECT count(*) FROM documents)::int AS papers, (SELECT count(*) FROM passages)::int AS passages`;

export async function probe<T>(work: Promise<T>): Promise<Probe<T>> {
    try {
        return { value: await work };
    } catch (err) {
        const { code, cause } = err as { code?: string; cause?: { code?: string } };
        return { failed: [code, cause?.code].includes("ECONNREFUSED") ? "off" : "problem" };
    }
}

async function getJson<T>(url: string): Promise<T> {
    const res = await fetch(url, { signal: AbortSignal.timeout(MONITOR_TIMEOUT_MS) });
    if (!res.ok) {
        await res.body?.cancel();
        throw new Error(`answered ${res.status}`);
    }
    return (await res.json()) as T;
}

/** Only whether something listens there. Sends nothing. */
const listens = (port: number) =>
    new Promise<void>((resolve, reject) => {
        const socket = connect({ host: "127.0.0.1", port, timeout: MONITOR_TIMEOUT_MS });
        socket.once("connect", () => { socket.destroy(); resolve(); });
        socket.once("timeout", () => { socket.destroy(); reject(new Error("silent")); });
        socket.once("error", reject);
    });

/** Asks Docker on this machine. Only reads. */
const docker = <T>(path: string) =>
    new Promise<T>((resolve, reject) => {
        const req = httpRequest({ socketPath: "/var/run/docker.sock", path, timeout: MONITOR_TIMEOUT_MS }, (res) => {
            let text = "";
            res.setEncoding("utf8").on("data", (part: string) => (text += part)).on("error", reject).on("end", () => {
                if (res.statusCode !== 200) return reject(new Error(`Docker answered ${res.statusCode}`));
                try { resolve(JSON.parse(text) as T); } catch (err) { reject(err as Error); }
            });
        });
        req.on("timeout", () => req.destroy(new Error("Docker is silent"))).on("error", reject).end();
    });

async function containerMemory(): Promise<Record<string, number>> {
    // The name filter keeps the containers of other projects out.
    const filters = encodeURIComponent(JSON.stringify({ name: ["^/?hps-"] }));
    const list = await docker<{ Id: string; Names: string[] }[]>(`/containers/json?filters=${filters}`);
    return Object.fromEntries(await Promise.all(list.map(async ({ Id, Names }) => {
        const { memory_stats: memory } = await docker<{ memory_stats: { usage?: number; stats?: { inactive_file?: number } } }>(
            `/containers/${Id}/stats?stream=false&one-shot=true`);
        // Without the file cache, the same way as `docker stats`.
        return [Names[0]?.slice(1) ?? Id, Math.round(((memory.usage ?? 0) - (memory.stats?.inactive_file ?? 0)) / 1e6)];
    })));
}

async function queueLengths(urls: string[], client: ReturnType<typeof impatientClient>) {
    const counts = await Promise.all(urls.map(async (QueueUrl) => {
        const { Attributes = {} } = await client.send(new GetQueueAttributesCommand({
            QueueUrl, AttributeNames: ["ApproximateNumberOfMessages", "ApproximateNumberOfMessagesNotVisible"],
        }));
        return [Number(Attributes.ApproximateNumberOfMessages), Number(Attributes.ApproximateNumberOfMessagesNotVisible)] as const;
    }));
    return { waiting: counts.reduce((sum, [n]) => sum + n, 0), taken: counts.reduce((sum, [, n]) => sum + n, 0) };
}

/** Returns a function that asks every part at the same time. Each answers for itself, so one failure hides nothing. */
export function createReader(): () => Promise<Reading> {
    const queues = [process.env.LOOKUPS_QUEUE_URL, process.env.PAPERS_QUEUE_URL].filter((url) => url !== undefined && url !== "") as string[];
    const sqs = queues.length > 0 ? impatientClient() : undefined;

    const readSlow = async () => {
        const [stored, queue, containers] = await Promise.all([
            probe(pool.query<{ papers: number; passages: number }>(STORED_SQL).then(({ rows }) => rows[0]!)),
            sqs && probe(queueLengths(queues, sqs)),
            probe(containerMemory()),
        ]);
        return { stored, queue, containers };
    };
    let slow: { at: number; reading: ReturnType<typeof readSlow> } | undefined;

    return async () => {
        const at = Date.now();
        if (slow === undefined || at - slow.at >= MONITOR_SLOW_EVERY_MS) slow = { at, reading: readSlow() };
        const [web, api, ml, chat, database, emulators, rest] = await Promise.all([
            probe(listens(WEB_PORT)),
            probe(getJson<Activity>(`http://127.0.0.1:${API_PORT}/activity`)),
            probe(getJson<MlActivity>(`${ML_URL}/health/activity`)),
            probe(getJson<{ models: { name: string; size: number }[] }>(`${CHAT_URL}/api/ps`)
                .then(({ models }) => models.map(({ name, size }) => ({ name, memoryMb: Math.round(size / 1e6) })))),
            probe(pool.query<{ connections: number; busy: number; programs: string[] }>(CONNECTIONS_SQL).then(({ rows }) => rows[0]!)),
            Promise.all(EMULATOR_PORTS.map((port) => probe(listens(port)))),
            slow.reading,
        ]);
        return { at, web, api, ml, chat, database, emulators, ...rest };
    };
}
