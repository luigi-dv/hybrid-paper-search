/**
 * Checks the answers of a chat model on our own papers: `npm run eval:chat [model]`.
 * With `-- model --all` it prints every answer, not only the bad ones. Needs the database, the ML service and Ollama.
 */
import { answer, type ChatEvent, type Source } from "@/chat/answer";
import { findPapers } from "@/chat/find";
import { ANSWERABLE, type ChatQuestion, UNANSWERABLE } from "@/eval/chatQuestions";
import { mean } from "@/eval/metrics";
import { CircuitBreaker } from "@/helpers";
import { createOllamaModel } from "@/services/chat";
import { pool } from "@/services/database";
import { createMlClient } from "@/services/ml";
import { createPaperIndex } from "@/services/paperIndex";

const model = createOllamaModel(process.argv[2]);
const engine = { index: createPaperIndex(pool), ml: createMlClient() };
const breaker = new CircuitBreaker({ failures: Infinity, cooldownMs: 0 });
const fail = (err: unknown) => { throw err; };
const plain = (text: string) => text.toLowerCase().replace(/[‑–]/g, "-");
/** Numbers in a text, without the ones in square brackets. */
const numbers = (text: string) => plain(text).replace(/\[[\d,\s]+\]/g, " ").replace(/(\d),(\d{3})/g, "$1$2").match(/\d+(?:\.\d+)?/g) ?? [];

async function ask({ text: question, arxivId, facts = [] }: ChatQuestion) {
    const found = await findPapers(pool, engine, question, fail);
    const start = performance.now();
    let sources: Source[] = [], text = "", firstMs = 0;
    let done: Extract<ChatEvent, { type: "done" }> | undefined;
    for await (const event of answer(question, found, { model, breaker, signal: new AbortController().signal, onFailure: fail })) {
        if (event.type === "sources") sources = event.sources;
        if (event.type === "text") { firstMs ||= performance.now() - start; text += event.text; }
        if (event.type === "done") done = event;
    }
    const cited = done?.cited ?? [];
    // Numbers that are in no cited abstract, nor in the question, were made up.
    const known = new Set(numbers(cited.map((n) => found.abstracts[n - 1]).join(" ") + " " + question));
    return {
        question, text, status: done?.status, firstMs, ms: performance.now() - start,
        found: sources.some((source) => source.arxivId === arxivId),
        rightSource: cited.some((n) => sources[n - 1]?.arxivId === arxivId),
        facts: facts.every((fact) => fact.split("|").some((spelling) => plain(text).includes(spelling))),
        madeUp: numbers(text).filter((n) => !known.has(n)),
    };
}

type Result = Awaited<ReturnType<typeof ask>>;
const share = (results: Result[], test: (r: Result) => boolean) =>
    `${results.filter(test).length} of ${results.length}`;

await ask({ text: "warm up" }); // loads the model
const good: Result[] = [], none: Result[] = [];
for (const question of ANSWERABLE) good.push(await ask(question));
for (const question of UNANSWERABLE) none.push(await ask(question));
const written = [...good, ...none].filter((r) => r.text);

console.log(`${model.name}
Questions with an answer
  search found the paper      ${share(good, (r) => r.found)}
  answered                    ${share(good, (r) => r.status === "answered")}
  right paper cited           ${share(good, (r) => r.rightSource)}
  right paper and every fact  ${share(good, (r) => r.rightSource && r.facts)}
Questions without an answer
  said so                     ${share(none, (r) => r.status === "no_answer")}
All answers
  with a made-up number       ${share(written, (r) => r.madeUp.length > 0)}
  first word / whole answer   ${(mean(written.map((r) => r.firstMs)) / 1000).toFixed(1)} s / ${(mean(written.map((r) => r.ms)) / 1000).toFixed(1)} s`);
const all = process.argv.includes("--all");
for (const r of [...good.filter((r) => all || !r.rightSource || !r.facts || r.madeUp.length), ...none.filter((r) => all || r.status !== "no_answer")]) {
    console.log(`\n? ${r.question}\n  [${r.status}, paper found: ${r.found}${r.madeUp.length ? `, made up: ${r.madeUp}` : ""}] ${r.text.trim().slice(0, 400)}`);
}
await pool.end();
