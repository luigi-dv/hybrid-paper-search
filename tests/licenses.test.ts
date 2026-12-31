/** Which license each paper has, and what it allows. */
import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";

import { LICENSE_LIST_MIN } from "@/constants";
import { fillLicenses } from "@/ingest/licenses";

const { isArxivUnavailable } = await import("@/services/papers");
const { allowsFullText, fetchLicense, listLicenses } = await import("@/services/papers/licenses");

afterEach(() => mock.restoreAll());

const BY = "http://creativecommons.org/licenses/by/4.0/";
const record = (id: string, license = "") =>
    `<record><header/><metadata><arXiv><id>${id}</id>${license && `<license>${license}</license>`}</arXiv></metadata></record>`;
const answer = (...bodies: string[]) => {
    const asked: URLSearchParams[] = [];
    mock.method(globalThis, "fetch", async (url: string) => {
        asked.push(new URL(url).searchParams);
        return new Response(`<OAI-PMH>${bodies.shift()}</OAI-PMH>`);
    });
    return asked;
};

test("only licenses that let anyone share and adapt allow full text", () => {
    for (const license of [BY, "https://creativecommons.org/licenses/by-sa/4.0/", "http://creativecommons.org/licenses/by/3.0"]) {
        assert.ok(allowsFullText(license), license);
    }
    for (const license of [
        null, undefined, "", "none", "http://arxiv.org/licenses/nonexclusive-distrib/1.0/",
        "http://creativecommons.org/licenses/by-nc-sa/4.0/", "http://creativecommons.org/licenses/by-nc-nd/4.0/",
        "http://creativecommons.org/licenses/by-nd/4.0/", `https://evil.example/?${BY}`, `${BY}x`,
    ]) assert.ok(!allowsFullText(license), String(license));
});

test("reads one license, and keeps an id that looks like a number", async () => {
    const asked = answer(
        `<GetRecord>${record("2612.43880", BY)}</GetRecord>`,
        `<GetRecord>${record("hep-th/9901001")}</GetRecord>`,
        `<error code='idDoesNotExist'>Nothing found</error>`,
    );
    assert.equal(await fetchLicense("2612.43880"), BY);
    assert.equal(await fetchLicense("hep-th/9901001"), "none");
    assert.equal(await fetchLicense("2511.99999"), undefined);
    assert.equal(asked[0]?.get("identifier"), "oai:arXiv.org:2612.43880");
});

test("reads every page of a list, and skips deleted papers", async () => {
    const asked = answer(
        `<ListRecords>${record("2612.00001", BY)}<record><header/></record><resumptionToken>a&amp;b</resumptionToken></ListRecords>`,
        `<ListRecords>${record("2612.00002")}<resumptionToken/></ListRecords>`,
    );
    const pages = [];
    for await (const page of listLicenses("2026-12-25")) pages.push([...page]);
    assert.deepEqual(pages, [[["2612.00001", BY]], [["2612.00002", "none"]]]);
    assert.equal(asked[0]?.get("from"), "2026-12-25");
    assert.deepEqual([...asked[1]!], [["verb", "ListRecords"], ["resumptionToken", "a&b"]]);
});

test("an arXiv error is never read as 'no license'", async () => {
    answer("<error code='badArgument'>no</error>");
    await assert.rejects(fetchLicense("2612.00001"), /badArgument/);
    for (const [status, body] of [[503, "Retry"], [200, "Rate exceeded."]] as const) {
        mock.method(globalThis, "fetch", async () => new Response(body, { status }));
        await assert.rejects(fetchLicense("2612.00001"), isArxivUnavailable);
    }
});

test("many recent papers come from the list, and the rest one by one", async () => {
    const now = new Date("2026-12-31T12:00:00Z");
    const recent = Array.from({ length: LICENSE_LIST_MIN }, (_, i) =>
        ({ arxivId: `new${i}`, publishedDate: i === 7 ? "2026-12-25" : "2026-12-29" }));
    const old = [{ arxivId: "old", publishedDate: "1999-01-01" }, { arxivId: "gone", publishedDate: "2020-01-01" }];

    const run = async (papers: typeof recent) => {
        const saved = new Map<string, string>();
        const calls: string[] = [];
        const missing = await fillLicenses(papers, {
            async *list(since) {
                calls.push(since);
                yield new Map([["not ours", BY], ...recent.slice(1).map((p): [string, string] => [p.arxivId, BY])]);
                yield new Map([["new0", "none"]]);
                assert.fail("must stop once every recent paper is found");
            },
            find: async (id) => { calls.push(id); return id === "gone" ? undefined : BY; },
        }, async (found) => { for (const [id, license] of found) saved.set(id, license); }, now);
        return { saved, calls, missing };
    };

    const many = await run([...recent, ...old]);
    assert.deepEqual(many.calls, ["2026-12-25", "old", "gone"]);
    assert.deepEqual(many.missing, ["gone"]);
    assert.equal(many.saved.size, recent.length + 1);
    assert.equal(many.saved.get("new0"), "none");
    assert.ok(!many.saved.has("not ours"));

    const few = await run([recent[0]!, ...old]);
    assert.deepEqual(few.calls, ["new0", "old", "gone"]);
});
