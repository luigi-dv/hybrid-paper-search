import assert from "node:assert/strict";
import { test } from "node:test";

import { closestSentences, sentencesOf } from "@/search/sentences";
import type { MlClient } from "@/services/ml";

const cut = (text: string) => sentencesOf(text).map(({ start, end }) => text.slice(start, end));
const ml = (sentences: MlClient["sentences"]) => ({ sentences }) as MlClient;

test("a text is cut at the end of sentences and paragraphs", () => {
    assert.deepEqual(cut("We train a small model. It reads every abstract!  \"Does it help?\" We say that it does."),
        ["We train a small model.", "It reads every abstract!", "We say that it does."]);
    assert.deepEqual(cut("A heading without a full stop\n\nThe next paragraph starts here."),
        ["A heading without a full stop", "The next paragraph starts here."]);
});

test("short forms, numbers and formulas do not end a sentence", () => {
    for (const text of [
        "This follows Chen et al. (2020) and the setup in Fig. 3 of their paper.",
        "The result of J. Smith improves by 3.5 points, e.g. BM25 alone.",
        "We minimise $f(x). Y = \\{1\\}$ over all of the papers.",
    ]) assert.deepEqual(cut(text), [text]);
});

test("each text gets its own best sentence", async () => {
    const texts = [
        { id: "a", text: "Cats sleep for most of the day. Dogs walk in the park a lot." },
        { id: "b", text: "One sentence has no alternative." },
        { id: "c", text: "Dogs bark at the postman daily. Birds sing in the morning sun." },
    ];
    const asked: string[] = [];
    const found = await closestSentences(ml(async (_, sentences) => {
        asked.push(...sentences);
        return sentences.map((s) => (s.startsWith("Dogs") ? 9 : 1));
    }), "dogs", texts);
    assert.equal(asked.length, 4);
    assert.deepEqual(found.map(({ of, start, end }) => [of.id, of.text.slice(start, end)]),
        [["a", "Dogs walk in the park a lot."], ["c", "Dogs bark at the postman daily."]]);
});

test("nothing is marked when no sentence is close enough", async () => {
    const text = "Cats sleep for most of the day. Dogs walk in the park a lot.";
    assert.deepEqual(await closestSentences(ml(async () => [7.9, 2]), "tax law", [{ text }]), []);
});

test("the model is not asked when there is nothing to choose, and never for more than it takes", async () => {
    assert.deepEqual(await closestSentences(ml(async () => assert.fail("asked")), "q", [{ text: "Only one sentence is here." }]), []);
    const long = { text: "This is one more sentence. ".repeat(200) };
    let asked = 0;
    await closestSentences(ml(async (_, sentences) => { asked = sentences.length; return sentences.map(() => 0); }), "q", [long, long]);
    assert.equal(asked, 200);
});
