import assert from "node:assert/strict";
import { test } from "node:test";

import type { Fetch } from "../src/lib/api.ts";
import { filtersOf, isAsked, isName, optionsFor, shortList, tagsOf, typingAt, withTag, without, yearOptions } from "../src/lib/tags.ts";

test("a tag is found in front of the caret", () => {
    const at = (text: string, caret = text.length) => {
        const typing = typingAt(text, caret);
        return typing && [typing.kind, typing.typed];
    };
    assert.deepEqual(at("agents @wei ch"), ["author", "wei ch"]);
    assert.deepEqual(at("author:"), ["author", ""]);
    assert.deepEqual(at("memory Topic: retrieval"), ["topic", "retrieval"]);
    assert.deepEqual(at("year:2024-2026"), ["year", "2024-2026"]);
    assert.deepEqual(at("@wei agents", 4), ["author", "wei"]);
    for (const text of ["precision @ 10", "me@example.org", "coauthor:x", "agents", ""]) assert.equal(at(text), undefined, text);
    assert.equal(at("agents @wei", 6), undefined);
});

test("choosing a tag leaves the other words", () => {
    const rest = (text: string, caret = text.length) => without(text, typingAt(text, caret)!);
    assert.equal(rest("agents @wei ch"), "agents");
    assert.equal(rest("long @wei memory", 9), "long memory");
    assert.equal(rest("author:li"), "");
});

test("tags live in the address, one of each kind", () => {
    const labels = (address: string) => tagsOf(new URLSearchParams(address)).map(({ label }) => label);
    assert.deepEqual(labels("q=a&authorName=Wei+Chen&category=cs.IR&yearFrom=2025&yearTo=2025"), ["Wei Chen", "cs.IR", "2025"]);
    assert.deepEqual([labels("yearFrom=2024"), labels("yearTo=2020"), labels("yearFrom=2020&yearTo=2024")], [["2024 or later"], ["2020 or earlier"], ["2020 to 2024"]]);
    assert.deepEqual(labels("author=chen"), ["any “chen”"]); // from an older link
    const old = new URLSearchParams("q=a&author=chen&limit=50&category=cs.IR");
    assert.equal(String(withTag(old, "author", { authorName: "Wei Chen" })), "q=a&category=cs.IR&authorName=Wei+Chen");
    assert.equal(String(withTag(old, "topic")), "q=a&author=chen");
    assert.equal(String(old), "q=a&author=chen&limit=50&category=cs.IR");
});

test("the API gets the tags without empty or unknown parts", () => {
    assert.deepEqual(filtersOf(new URLSearchParams("q=a&authorName=Wei+Chen&category=&yearFrom=2025&rerank=true&limit=50")), { authorName: "Wei Chen", yearFrom: "2025" });
});

test("an author with a tag is never hidden behind the others", () => {
    const authors = ["Ana Sol", "Wei Chen", "Li Moe", "Kurt Godel"];
    assert.deepEqual(shortList(authors, {}), ["Ana Sol"]);
    assert.deepEqual(shortList(authors, { authorName: "Kurt Gödel" }), ["Ana Sol", "Kurt Godel"]); // the API finds every spelling
    assert.deepEqual(shortList(authors, { authorName: "Ana Sol" }), ["Ana Sol"]);
    assert.deepEqual(shortList(authors, { author: "chen" }), ["Ana Sol", "Wei Chen"]);
    assert.deepEqual(shortList(authors.slice(0, 3), { authorName: "Li Moe" }), authors.slice(0, 3));
    assert.equal(isAsked("Wei Ming Chen", { authorName: "Wei Chen" }), false);
    assert.deepEqual(["李雷", ":"].map(isName), [true, false]);
});

test("years are offered only when the API takes them", () => {
    const labels = (typed: string) => yearOptions(typed, 2026).map(({ label }) => label);
    assert.deepEqual(labels(""), ["2026", "2025", "2024", "2023", "2022"]);
    assert.deepEqual(labels("2025"), ["2025", "2025 or later", "2025 or earlier"]);
    assert.deepEqual(yearOptions("2020 - 2024", 2026).map(({ set }) => set), [{ yearFrom: "2020", yearTo: "2024" }]);
    for (const typed of ["1200", "2024-2020", "soon", "20255"]) assert.deepEqual(labels(typed), [], typed);
});

test("suggestions show what the API says", async () => {
    const asked: string[] = [];
    const answers = (suggestions: object[]): Fetch => async (path) => { asked.push(String(path)); return Response.json({ suggestions }); };
    const { signal } = new AbortController();
    assert.deepEqual(await optionsFor(answers([{ name: "Wei Chen", papers: 1 }]), { kind: "author", typed: "wei c" }, signal),
        [{ key: "Wei Chen", label: "Wei Chen", detail: "1 paper", set: { authorName: "Wei Chen" } }]);
    assert.deepEqual(await optionsFor(answers([{ id: "cs.IR", name: "Information Retrieval", papers: 41 }]), { kind: "topic", typed: "" }, signal),
        [{ key: "cs.IR", label: "Information Retrieval", detail: "cs.IR, 41 papers", set: { category: "cs.IR" } }]);
    assert.deepEqual(asked, ["/suggest/authors?q=wei+c", "/suggest/categories?q="]);
});
