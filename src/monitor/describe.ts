import { CHAT_MODEL, MONITOR_WINDOW_MS, WORKER_SEEN_MS } from "@/constants";

import type { Probe, Reading } from "./probes";

export type State = "working" | "ready" | "off" | "problem";

export interface Part { id: string; name: string; uses: string; state: State; note: string; memoryMb?: number | undefined }

/** What the page shows. */
export interface View {
    at: number;
    parts: Part[];
    /** The connections that were used since the reading before, as "from-to". */
    used: string[];
    /** How many seconds the numbers below cover. */
    seconds: number;
    requests: { name: string; active: number; finished: number; failed: number; ms: number | null }[];
    stages: { name: string; finished: number; ms: number }[];
}

const ROUTES: Record<string, string> = {
    "/search": "Search", "/search/keyword": "Search, words only", "/search/vector": "Search, meaning only",
    "/suggest/authors": "Suggest authors", "/suggest/categories": "Suggest topics",
    "/chat": "Ask", "/papers": "Add a paper", "/papers/status": "Status of an added paper",
};
const STAGES: Record<string, string> = {
    index: "Check for new papers", filter: "Apply filters", bm25: "Compare words", embed: "Turn the text into a vector",
    vector: "Find near vectors", passages: "Read the sections", rerank: "Rerank",
};
const WORKERS: Record<string, string> = { "hps-lookup": "lookup", "hps-worker": "papers" };

const valueOf = <T>(probe: Probe<T> | undefined): T | undefined => (probe && "value" in probe ? probe.value : undefined);
const plural = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);

/** Turns the readings of the last minute, oldest first, into what the page shows. Asks nothing itself. */
export function describe(history: Reading[], workersSeen: Record<string, number> = {}): View {
    const now = history.at(-1);
    if (now === undefined) throw new Error("nothing was read yet");
    const api = valueOf(now.api), ml = valueOf(now.ml), chat = valueOf(now.chat), database = valueOf(now.database);

    // The API counts from its start. After a restart, older totals mean nothing.
    const same = history.filter((reading) => api !== undefined && valueOf(reading.api)?.startedAt === api.startedAt);
    const first = same[0], before = same.at(-2);
    const since = (from: Reading | undefined, kind: "routes" | "stages", name: string, field: "finished" | "failed" | "ms") => {
        const read = (reading: Reading | undefined) =>
            (valueOf(reading?.api)?.[kind] as Record<string, Partial<Record<typeof field, number>>> | undefined)?.[name]?.[field] ?? 0;
        return from === undefined ? 0 : read(now) - read(from);
    };
    const routes = Object.entries(api?.routes ?? {});
    const ranLately = (...names: string[]) =>
        routes.some(([name, { active }]) => names.includes(name) && (active > 0 || since(before, "routes", name, "finished") > 0));
    const stageRan = (...names: string[]) => names.some((name) => since(before, "stages", name, "finished") > 0);
    const active = sum(routes.map(([, route]) => route.active));
    const apiWorks = ranLately(...routes.map(([name]) => name));
    const asking = ranLately("/chat");

    const mlBefore = valueOf(history.at(-2)?.ml);
    const mlJobs = Object.entries(ml ?? {}) as [keyof NonNullable<typeof ml>, { running: number; waiting: number; finished: number }][];
    const mlRunning = sum(mlJobs.map(([, job]) => job.running)), mlWaiting = sum(mlJobs.map(([, job]) => job.waiting));
    const mlDone = mlBefore === undefined ? 0 : sum(mlJobs.map(([kind, job]) => Math.max(0, job.finished - mlBefore[kind].finished)));

    const stored = valueOf(now.stored), queue = valueOf(now.queue), memory = valueOf(now.containers);
    const memoryOf = (start: string) => {
        const found = Object.entries(memory ?? {}).filter(([name]) => name.startsWith(start));
        return found.length === 0 ? undefined : sum(found.map(([, mb]) => mb));
    };
    const workers = Object.entries(WORKERS).filter(([name]) => now.at - (workersSeen[name] ?? -Infinity) <= WORKER_SEEN_MS);
    const emulators = now.emulators.filter((one) => "value" in one).length;

    /** The state of a part that answered, or why it did not. */
    const part = (id: string, name: string, uses: string, probe: Probe<unknown>, works: boolean, note: string, missing: string, memoryMb?: number): Part =>
        "failed" in probe
            ? { id, name, uses, state: probe.failed, note: missing }
            : { id, name, uses, state: works ? "working" : "ready", note, memoryMb };

    const parts: Part[] = [
        part("web", "Page", "SvelteKit", now.web, false, "Shows the search in the browser.", "Nobody can open the search page."),
        part("api", "API", "Fastify", now.api, apiWorks, active > 0 ? `${plural(active, "request")} now.` : "Waits for requests.",
            "failed" in now.api && now.api.failed === "off" ? "No search and no answers." : "It answers, but not with its numbers.", api?.memoryMb),
        part("database", "Database", "PostgreSQL with pgvector", now.database, (database?.busy ?? 0) > 0,
            `${stored ? `${plural(stored.papers, "paper")}, ${plural(stored.passages, "passage")}. ` : ""}${plural(database?.connections ?? 0, "connection")}.`,
            "Nothing works without it.", memoryOf("hps-db")),
        part("ml", "ML service", "Embedding model and reranker", now.ml, mlRunning > 0 || mlDone > 0,
            mlWaiting > 0 ? `${mlRunning} running, ${mlWaiting} waiting.` : "Turns text into vectors.", "Search compares words only.", memoryOf("hps-ml")),
        part("chat", "Chat model", "Ollama", now.chat, asking && (chat?.length ?? 0) > 0,
            chat && chat.length > 0 ? `${chat.map(({ name }) => name).join(", ")} in memory.` : `${CHAT_MODEL} is not in memory. The next question loads it.`,
            "Ask shows the papers, without a written answer.", chat && chat.length > 0 ? sum(chat.map(({ memoryMb }) => memoryMb)) : undefined),
        now.queue === undefined
            ? { id: "queue", name: "Queue", uses: "SQS", state: "off", note: "Not set up here, so nobody can add papers." }
            : part("queue", "Queue", "SQS", now.queue, (queue?.taken ?? 0) > 0, `${queue?.waiting} waiting, ${queue?.taken} being worked on.`, "Nobody can add papers."),
        workers.length > 0
            ? { id: "workers", name: "Workers", uses: "Read the queue and save papers", state: (queue?.taken ?? 0) > 0 ? "working" : "ready", note: `Running: ${workers.map(([, name]) => name).join(" and ")}.` }
            : { id: "workers", name: "Workers", uses: "Read the queue and save papers", state: "off", note: `Not seen for ${WORKER_SEEN_MS / 1000} seconds.` },
        {
            id: "aws", name: "AWS Emulator", uses: "Ireland and Frankfurt", state: emulators === 0 ? "off" : emulators < now.emulators.length ? "problem" : "ready",
            note: `${emulators} of ${now.emulators.length} regions on.`, memoryMb: memoryOf("hps-aws"),
        },
    ];

    const works = (id: string) => parts.some((one) => one.id === id && (one.state === "working" || one.state === "ready"));
    const used = [
        // Every search and question asks the database first whether there are new papers.
        stageRan("index", "filter", "vector", "passages") || ranLately("/search/keyword", "/search/vector", "/search/sentences", "/papers", "/papers/status", "/suggest/authors", "/suggest/categories") ? "api-database" : "",
        stageRan("embed", "rerank") || ranLately("/search/vector", "/search/sentences") ? "api-ml" : "",
        asking ? "api-chat" : "",
        ranLately("/papers") ? "api-queue" : "",
        (queue?.taken ?? 0) > 0 && workers.length > 0 ? "queue-workers" : "",
    ].filter((link) => link !== "" && works(link.split("-")[1]!));

    return {
        at: now.at,
        parts,
        used,
        seconds: first === undefined ? 0 : Math.round((now.at - first.at) / 1000),
        requests: routes.map(([route, { active: running }]) => {
            const finished = since(first, "routes", route, "finished");
            return {
                name: ROUTES[route] ?? route, active: running, finished, failed: since(first, "routes", route, "failed"),
                ms: finished === 0 ? null : since(first, "routes", route, "ms") / finished,
            };
        }).filter(({ active: running, finished }) => running > 0 || finished > 0),
        stages: Object.keys(api?.stages ?? {}).flatMap((stage) => {
            const finished = since(first, "stages", stage, "finished");
            return finished === 0 ? [] : [{ name: STAGES[stage] ?? stage, finished, ms: since(first, "stages", stage, "ms") / finished }];
        }),
    };
}

/** Reads again and again while somebody watches, and not at all otherwise. */
export function createWatch(read: () => Promise<Reading>, everyMs: number, onError: (err: unknown) => void) {
    const viewers = new Set<(view: View) => void>();
    const seen: Record<string, number> = {};
    let history: Reading[] = [];
    let latest: View | undefined;
    let timer: NodeJS.Timeout | undefined;
    let running = false;

    const look = async () => {
        const start = Date.now();
        running = true;
        try {
            const reading = await read();
            for (const name of valueOf(reading.database)?.programs ?? []) seen[name] = reading.at;
            history = [...history.filter(({ at }) => reading.at - at <= MONITOR_WINDOW_MS), reading];
            latest = describe(history, seen);
            for (const show of viewers) show(latest);
        } catch (err) {
            onError(err);
        }
        running = false;
        if (viewers.size > 0) timer = setTimeout(look, Math.max(0, everyMs - (Date.now() - start)));
        else stop();
    };
    const stop = () => {
        clearTimeout(timer);
        timer = undefined;
        history = [];
        latest = undefined;
    };

    return {
        /** Calls `show` for every new view. Returns the function that ends it. */
        join(show: (view: View) => void): () => void {
            viewers.add(show);
            if (latest) show(latest);
            if (!running && timer === undefined) void look();
            return () => {
                viewers.delete(show);
                if (viewers.size === 0 && !running) stop();
            };
        },
    };
}
