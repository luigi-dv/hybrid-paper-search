/**
 * Does searching the full text find more, and does it leave the other searches alone? `npm run eval:fulltext`.
 * Needs the database and the ML service. Every score is over the whole search, on our own papers.
 */
import { HYBRID_DENSE_WEIGHT, HYBRID_DEPTH, nearestPassagesSql, nearestSql, SET_EF_SEARCH_SQL } from "@/constants";
import { ANSWERABLE } from "@/eval/chatQuestions";
import { BODY_QUESTIONS } from "@/eval/fullTextQuestions";
import { mean, pairedBootstrap } from "@/eval/metrics";
import { inTransaction, toVectorLiteral } from "@/helpers";
import { Bm25Index } from "@/search/bm25";
import { weighted } from "@/search/fusion";
import { pool } from "@/services/database";
import { embed } from "@/services/embedding";
import { activeModel, checkModel } from "@/services/embedding/models";
import { createPaperIndex } from "@/services/paperIndex";
import type { Hit } from "@/types";

const active = await activeModel(pool);
if (!active) throw new Error("no papers stored");
const index = await createPaperIndex(pool)();

const { rows: passages } = await pool.query<{ chunkId: string; text: string }>(`
    SELECT c.id AS "chunkId", p.heading || ' ' || s.content AS text
    FROM passages AS s JOIN paper_parts AS p ON p.id = s.part_id
                       JOIN chunks AS c ON c.document_id = p.document_id AND c.position = 0
    ORDER BY s.id`);
let start = performance.now();
const words = new Bm25Index(passages.map(({ text }) => text));
console.log(`${passages.length} passages of ${new Set(passages.map((p) => p.chunkId)).size} papers, word index built in ${Math.round(performance.now() - start)} ms`);
const paperOf = passages.map(({ chunkId }) => index.position.get(chunkId) ?? -1);

/** The best passage counts for its paper. */
const best = (hits: Hit[]): Hit[] => {
    const seen = new Set<number>();
    return hits.filter(({ doc }) => !seen.has(doc) && seen.add(doc));
};

interface Lists { bm25: Hit[]; dense: Hit[]; passageBm25: Hit[]; passageDense: Hit[] }
async function lists(text: string, vector: number[]): Promise<Lists> {
    const literal = toVectorLiteral(vector);
    const [dense, passageDense] = await inTransaction(pool, async (client) => {
        await client.query(SET_EF_SEARCH_SQL, [String(HYBRID_DEPTH)]);
        const run = async (sql: string) =>
            (await client.query<{ chunkId: string; score: number }>(sql, [literal, HYBRID_DEPTH])).rows
                .map(({ chunkId, score }) => ({ doc: index.position.get(chunkId) ?? -1, score }));
        return [await run(nearestSql(active!)), await run(nearestPassagesSql(active!))];
    });
    return {
        bm25: index.bm25.search(text, HYBRID_DEPTH), dense,
        passageBm25: best(words.search(text, HYBRID_DEPTH).map(({ doc, score }) => ({ doc: paperOf[doc] ?? -1, score }))),
        passageDense: best(passageDense),
    };
}

/** Both rankings hold cosines of the same model, so a paper is as near as its nearest text. */
const nearest = (a: Hit[], b: Hit[]) => best([...a, ...b].sort((x, y) => y.score - x.score));
const w = HYBRID_DENSE_WEIGHT;
const before = (l: Lists) => weighted(l.bm25, l.dense, w);
const METHODS: Record<string, (l: Lists) => Hit[]> = {
    "abstracts only (now)": before,
    "+ passage vectors": (l) => weighted(l.bm25, nearest(l.dense, l.passageDense), w),
    "passages only": (l) => weighted(l.passageBm25, l.passageDense, w),
    ...Object.fromEntries([0.2, 0.3, 0.4, 0.5, 0.6].map((share) =>
        [`+ ${share} of passage hybrid`, (l: Lists) => weighted(before(l), weighted(l.passageBm25, l.passageDense, w), share)])),
    ...Object.fromEntries([0.2, 0.3, 0.4, 0.5].map((share) =>
        [`nearest text, words ${share} passages`, (l: Lists) => weighted(weighted(l.bm25, l.passageBm25, share), nearest(l.dense, l.passageDense), w)])),
};

const lastSentence = (text: string) => text.trim().split(/(?<=[.!?])\s+(?=[A-Z])/).at(-1)!.slice(0, 400);
const open = new Set(paperOf);
const sentences = (isOpen: boolean) => index.chunks.flatMap(({ content, arxivId }, doc) =>
    (open.has(doc) === isOpen ? [{ text: lastSentence(content), arxivId }] : []));
const SETS: Record<string, { text: string; arxivId: string }[]> = {
    "body, to choose": BODY_QUESTIONS.filter((_, i) => i % 2 === 0),
    "body, held out": BODY_QUESTIONS.filter((_, i) => i % 2 === 1),
    "old questions": ANSWERABLE.flatMap(({ text, arxivId }) => (arxivId ? [{ text, arxivId }] : [])),
    // Papers without full text must not sink below the others.
    "abstract sentences, open papers": sentences(true),
    "abstract sentences, other papers": sentences(false),
};

for (const [name, questions] of Object.entries(SETS)) {
    const vectors: number[][] = [];
    for (let i = 0; i < questions.length; i += 32) {
        const batch = await embed(questions.slice(i, i + 32).map(({ text }) => text), true);
        checkModel(batch.model, active);
        vectors.push(...batch.embeddings);
    }
    start = performance.now();
    const found: Lists[] = [];
    for (const [i, { text }] of questions.entries()) found.push(await lists(text, vectors[i] ?? []));
    console.log(`\n${name}: ${questions.length} questions, ${((performance.now() - start) / questions.length).toFixed(0)} ms each without the embedding`);
    console.log(`${"".padEnd(36)} first   top 5   MRR@10   change in MRR (95%)`);
    let base: number[] | undefined;
    for (const [method, rank] of Object.entries(METHODS)) {
        const ranks = found.map((l, i) => rank(l).findIndex(({ doc }) => index.chunks[doc]?.arxivId === questions[i]?.arxivId) + 1);
        const rr = ranks.map((r) => (r > 0 && r <= 10 ? 1 / r : 0));
        base ??= rr;
        const d = pairedBootstrap(rr, base);
        const count = (k: number) => String(ranks.filter((r) => r > 0 && r <= k).length).padStart(5);
        console.log(`${method.padEnd(36)} ${count(1)}   ${count(5)}   ${mean(rr).toFixed(3)}    ${d.mean >= 0 ? "+" : ""}${d.mean.toFixed(3)} (${d.low.toFixed(3)} to ${d.high.toFixed(3)})`);
    }
}
await pool.end();
