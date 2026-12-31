import assert from "node:assert/strict";
import { test } from "node:test";

import { cut } from "@/ingest/cut";

test("a section is cut at paragraphs, then sentences, then words, and nothing is lost", () => {
    assert.deepEqual(cut("One.\n\nTwo.", 20), ["One.\n\nTwo."]);
    assert.deepEqual(cut("First one.\n\nSecond one.", 15), ["First one.", "Second one."]);
    assert.deepEqual(cut("A b c. D e f. G h.", 13), ["A b c. D e f.", "G h."]);
    assert.deepEqual(cut("one two three", 8), ["one two", "three"]);
    assert.deepEqual(cut("abcdefgh", 3), ["abc", "def", "gh"]);
    assert.deepEqual(cut("", 10), []);

    const text = Array.from({ length: 60 }, (_, i) => `Sentence ${i} has ${"many ".repeat(i)}words.${i % 7 ? " " : "\n\n"}`).join("").trim();
    const passages = cut(text, 200);
    assert.ok(passages.every((passage) => passage.length > 0 && passage.length <= 200));
    assert.equal(passages.join(" ").replace(/\s+/g, " "), text.replace(/\s+/g, " "));
});
