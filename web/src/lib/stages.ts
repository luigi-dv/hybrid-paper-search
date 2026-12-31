import type { Measured } from "./chat.ts";

export interface Stage {
    name: string;
    ms: number;
    /** Which color, 1 to 4. Rest has none. */
    color?: 1 | 2 | 3 | 4;
}

const sum = (stages: Record<string, number>, names: string[]) => names.reduce((total, name) => total + (stages[name] ?? 0), 0);

/** The stages of a search. What the API did not measure, such as the network, is "Rest". */
export function searchStages(stages: Record<string, number>, ms: number): Stage[] {
    const known = sum(stages, Object.keys(stages));
    // Without any measurement, "Rest" would say more than we know.
    if (known === 0) return [];
    const all: Stage[] = [
        { name: "Words", ms: sum(stages, ["index", "filter", "bm25"]), color: 1 },
        { name: "Embedding", ms: sum(stages, ["embed"]), color: 2 },
        { name: "Vectors", ms: sum(stages, ["vector", "passages"]), color: 3 },
        { name: "Reranking", ms: sum(stages, ["rerank"]), color: 4 },
        { name: "Rest", ms: Math.max(0, ms - known) },
    ];
    return all.filter((stage) => stage.ms > 0);
}

/** The stages of a written answer. `firstWord` is 0 or missing while the model still reads. */
export function answerStages(search: number, firstWord: number | undefined, now: number): Stage[] {
    if (!search) return [{ name: "Search", ms: now, color: 1 }];
    const read = firstWord || now;
    const all: Stage[] = [
        { name: "Search", ms: search, color: 1 },
        { name: "Reading", ms: read - search, color: 2 },
        { name: "Writing", ms: now - read, color: 3 },
    ];
    return all.filter((stage) => stage.ms > 0);
}

export const measuredStages = ({ searchMs, firstWordMs, ms }: Measured) => answerStages(searchMs, firstWordMs, ms);

/** 0.42 -> "0.4 ms", 41.2 -> "41 ms", 3400 -> "3.4 s" */
export function duration(ms: number): string {
    if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
    return `${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`;
}
