import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Relevant documents of one query: document number -> grade (1 or more). */
export type Relevant = Map<number, number>;

export interface EvalQuery {
    id: string;
    text: string;
    relevant: Relevant;
}

export interface Dataset {
    /** Title and text together: BM25 and dense search see the same text. */
    docs: string[];
    queries: EvalQuery[];
}

export type Split = "train" | "test";

interface Row {
    _id: string;
    title?: string;
    text: string;
}

/**
 * Loads a dataset in BEIR format. The test split is refused unless `unlockTest`
 * is set, because it is used once, for the final results.
 * Train queries whose text also appears in test are left out.
 */
export function loadDataset(dir: string, split: Split, unlockTest = false): Dataset {
    if (split === "test" && !unlockTest) {
        throw new Error("The test split is locked. It is for the final results only.");
    }

    const corpus = readRows(join(dir, "corpus.jsonl"));
    const docNumber = new Map(corpus.map((row, i) => [row._id, i]));
    const texts = new Map(readRows(join(dir, "queries.jsonl")).map((row) => [row._id, row.text]));
    const heldOut = new Set(
        split === "train" ? readQrels(dir, "test").map((row) => texts.get(row.query)) : [],
    );

    const queries = new Map<string, EvalQuery>();
    for (const { query: id, doc: docId, grade } of readQrels(dir, split)) {
        const text = texts.get(id);
        const doc = docNumber.get(docId);
        if (text === undefined || doc === undefined) {
            throw new Error(`qrels name an unknown query or document: ${id}, ${docId}`);
        }
        if (grade === 0 || heldOut.has(text)) continue;

        let query = queries.get(id);
        if (query === undefined) queries.set(id, (query = { id, text, relevant: new Map() }));
        query.relevant.set(doc, grade);
    }

    return {
        docs: corpus.map((row) => `${row.title ?? ""} ${row.text}`.trim()),
        queries: [...queries.values()],
    };
}

function lines(path: string): string[] {
    return readFileSync(path, "utf8").split("\n").filter((line) => line.trim() !== "");
}

function readRows(path: string): Row[] {
    return lines(path).map((line) => JSON.parse(line) as Row);
}

function readQrels(dir: string, split: Split): { query: string; doc: string; grade: number }[] {
    // The first line is a header.
    return lines(join(dir, "qrels", `${split}.tsv`)).slice(1).map((line) => {
        const [query, doc, grade] = line.trim().split("\t");
        if (query === undefined || doc === undefined || grade === undefined) {
            throw new Error(`Bad qrels line: ${line}`);
        }
        return { query, doc, grade: Number(grade) };
    });
}
