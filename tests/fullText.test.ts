/** Reading the web version of a paper, and what we keep of it. */
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { fillFullTexts } from "@/ingest/fullTexts";
import type { FullTextResult } from "@/types";

process.env.POSTGRES_PASSWORD ??= "unused";
const { isArxivUnavailable } = await import("@/services/papers");
const { fetchFullText } = await import("@/services/papers/fullText");
const { isOpenName } = await import("@/services/papers/licenses");
const { readFullText } = await import("@/services/papers/readFullText");
const { createLogger } = await import("@/services/logger");

afterEach(() => mock.restoreAll());

const math = (tex: string) => `<math alttext="${tex}"><semantics><mi>x</mi><annotation>${tex}</annotation></semantics></math>`;
const p = (text: string) => `<div class="ltx_para"><p class="ltx_p">${text}</p></div>`;
const title = (tag: string, text: string, kind = "section") =>
    `<h2 class="ltx_title ltx_title_${kind}">${tag && `<span class="ltx_tag">${tag} </span>`}${text}</h2>`;
const caption = (tag: string, text: string) => `<figcaption class="ltx_caption"><span class="ltx_tag">${tag}</span>${text}</figcaption>`;
const page = (body: string, license = "CC BY 4.0", id = "2612.00001v2") =>
    `<nav>Menu</nav><a id="license-tr">\n License: ${license}\n</a><div id="watermark-tr">\narXiv:${id} [cs.CL] 29 Dec 2026</div>
     <article class="ltx_document"><h1 class="ltx_title ltx_title_document">Title</h1>
     <div class="ltx_authors">someone@example.org</div><div class="ltx_abstract">${p("Abstract.")}</div>${body}</article>`;

test("splits a paper into its sections, with their numbers and headings", () => {
    const text = readFullText(page(`
        <section id="S1" class="ltx_section">${title("1", "Results")}
          <section id="S1.SS1" class="ltx_subsection">${title("1.1", "Main")}${p("First\n paragraph.")}
            <section class="ltx_paragraph"><h4 class="ltx_title ltx_title_paragraph">Models.</h4>${p("Two models.")}</section>
          </section>
        </section>
        <section id="S3" class="ltx_section">${title("III-B", "Costs")}${p("Low.")}</section>
        <section id="Sx1" class="ltx_section">${title("", "Limitations")}${p("Some.")}</section>
        <section id="bib" class="ltx_bibliography">${title("", "References", "bibliography")}${p("Someone else.")}</section>
        <section id="A1" class="ltx_appendix">${title("Appendix A", "Proofs")}
          <section id="A1.SS1" class="ltx_subsection">${title("A.1", "Lemma")}${p("Proof.")}</section></section>`));
    assert.deepEqual([text?.arxivId, text?.version, text?.license], ["2612.00001", 2, "CC BY 4.0"]);
    // "Results" itself has no text, only a subsection.
    assert.deepEqual(text?.parts.map((part) => [part.label, part.heading, part.anchor, part.content]), [
        ["Section 1.1", "Results > Main", "S1.SS1", "First paragraph.\n\nModels. Two models."],
        ["Section III-B", "Costs", "S3", "Low."],
        [null, "Limitations", "Sx1", "Some."],
        ["Appendix A.1", "Proofs > Lemma", "A1.SS1", "Proof."],
    ]);
});

test("keeps formulas as LaTeX, and leaves out footnotes and tables", () => {
    const text = readFullText(page(p(`From ${math("-10")} to ${math("\\alpha_{1}")}<span class="ltx_note">1 Note</span>, see
        <a class="ltx_ref ltx_refmacro_autoref">Table 5</a>replaces it.<table class="ltx_equation"><tr><td>${math("E=mc^{2}")}</td><td>(1)</td></tr></table>`)));
    assert.equal(text?.parts[0]?.content.replace(/\s+/g, " "), "From -10 to $\\alpha_{1}$, see Table 5 replaces it. $E=mc^{2}$ (1)");
});

test("keeps each caption once, with the captions of the images inside", () => {
    const text = readFullText(page(`<section id="S1" class="ltx_section">${title("1", "Results")}${p("Text.")}
        <figure id="F1" class="ltx_figure"><div><figure id="F1.a">${caption("(a) ", "Left.")}</figure>
          <figure id="F1.b">${caption("(b) ", "Right.")}</figure></div>${caption("Figure 1: ", `Gain of ${math("\\pm 1")}.`)}</figure>
        <figure class="ltx_figure"><figure id="T1">${caption("Table 1: ", "One.")}<table class="ltx_tabular"><tr><td>0.5</td></tr></table></figure>
          <figure id="T2">${caption("Table 2: ", "Two.")}</figure></figure></section>`));
    assert.deepEqual(text?.parts.map((part) => [part.kind, part.label, part.heading, part.anchor, part.content]), [
        ["section", "Section 1", "Results", "S1", "Text."],
        ["caption", "Figure 1", "Results", "F1", "Gain of $\\pm 1$. (a) Left. (b) Right."],
        ["caption", "Table 1", "Results", "T1", "One."],
        ["caption", "Table 2", "Results", "T2", "Two."],
    ]);
});

test("the text is kept only when the page itself shows an open license", async () => {
    for (const name of ["CC BY 4.0", "CC BY-SA 4.0"]) assert.ok(isOpenName(name));
    for (const name of ["", "CC BY-NC-SA 4.0", "CC BY-NC-ND 4.0", "arXiv.org perpetual non-exclusive license", "CC BY 4.0 x"]) {
        assert.ok(!isOpenName(name), name);
    }
    const answer = (body: string, status = 200) => mock.method(globalThis, "fetch", async () => new Response(body, { status }));
    answer(page(p("Text."), "CC BY-NC-ND 4.0"));
    assert.deepEqual(await fetchFullText("2612.00001"), { status: "not_open", version: 2, license: "CC BY-NC-ND 4.0", parts: [] });
    answer(page(p("Text.")));
    const stored = await fetchFullText("2612.00001");
    assert.ok(stored.status === "stored" && stored.parts.length === 1);
    answer(page(""));
    assert.equal((await fetchFullText("2612.00001")).status, "unreadable");
});

test("a missing page is remembered, and an error or another paper's page is not", async () => {
    const answer = (body: string, status = 200) => mock.method(globalThis, "fetch", async () => new Response(body, { status }));
    answer("No HTML", 404);
    assert.deepEqual(await fetchFullText("2612.00001"), { status: "no_page" });
    answer("Retry", 503);
    await assert.rejects(fetchFullText("2612.00001"), isArxivUnavailable);
    answer(page(p("Text.")));
    await assert.rejects(fetchFullText("2612.00002"), /not 2612.00002/);
    answer("Rate exceeded.");
    await assert.rejects(fetchFullText("2612.00001"), /not 2612.00001/);
});

test("one bad paper does not stop the others, and an outage does", async () => {
    const papers = ["a", "bad", "c", "down", "e"].map((arxivId, i) => ({ id: String(i), arxivId }));
    const run = async (list: typeof papers) => {
        const saved: string[] = [];
        const counts = await fillFullTexts(list, {
            fetch: async (arxivId): Promise<FullTextResult> => {
                if (arxivId === "bad" || arxivId === "down") throw new Error(arxivId);
                return { status: "no_page" };
            },
            save: async (id) => { saved.push(id); },
            isOutage: (err) => (err as Error).message === "down",
            log: createLogger({ write() {} }),
        }).catch((err: Error) => err.message);
        return [counts, saved];
    };
    assert.deepEqual(await run(papers.slice(0, 3)), [{ no_page: 2, failed: 1 }, ["0", "2"]]);
    assert.deepEqual(await run(papers), ["down", ["0", "2"]]);
});
