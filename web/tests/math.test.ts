import assert from "node:assert/strict";
import { test } from "node:test";

import { draw as katex } from "../src/lib/math/katex.ts";
import { piecesOf } from "../src/lib/math/pieces.ts";
import { draw as temml } from "../src/lib/math/temml.ts";

const formulas = (text: string) => piecesOf(text).flatMap((piece) => ("tex" in piece ? [piece.tex] : []));
const joined = (text: string) => piecesOf(text).map((piece) => ("tex" in piece ? piece.source : piece.text)).join("");

test("formulas are found between dollar signs", () => {
    assert.deepEqual(piecesOf("a score $s_{k}$, then"), [{ text: "a score " }, { tex: "s_{k}", source: "$s_{k}$" }, { text: ", then" }]);
    assert.deepEqual(formulas("$n$ of $$x^2$$ and $ \\alpha $"), ["n", "x^2", "\\alpha"]);
    assert.deepEqual(formulas("$1.90\\times$2 faster, $\\$5$ each"), ["1.90\\times", "\\$5"]);
    assert.deepEqual(piecesOf(""), []);
});

test("amounts of money stay text", () => {
    for (const text of ["$5 and $10", "$5-$10", "from $5 to US$ 10", "it costs $5", "\\$5 and \\$6", "$$", "$ $"]) {
        assert.deepEqual(formulas(text), [], text);
    }
    assert.deepEqual(formulas("$5 per run with $\\alpha$ fixed"), ["\\alpha"]);
});

test("a formula that was cut in half does not take the text after it", () => {
    assert.deepEqual(formulas("s_{k}$ of size $n$ here"), ["n"]);
    assert.deepEqual(formulas("size $n$ and $\\frac{a}"), ["n"]);
    assert.deepEqual(formulas("open $x_1\n\nnext $y$"), ["y"]);
});

test("no text is lost", () => {
    for (const text of ["$5 and $x_1$ or $", "$$a$ b$$", "a\\$b $c$ d", "$a$$b$", "$\\"]) assert.equal(joined(text), text);
});

for (const [name, draw] of Object.entries({ temml, katex })) {
    test(`${name} writes MathML, which screen readers can read`, () => {
        assert.match(draw("s_{k}"), /<math[^]*<msub><mi>s<\/mi><mi>k<\/mi><\/msub>/);
    });

    test(`${name} throws on a formula it cannot read, so that the source is shown`, () => {
        assert.throws(() => draw("\\notACommand"));
        assert.throws(() => draw("\\frac{a}"));
    });

    test(`${name} adds no tags, links or handlers from a paper`, () => {
        for (const tex of ["\\text{<img src=x onerror=alert(1)>}", "<script>", "\\href{javascript:alert(1)}{x}",
            "\\htmlData{a=b}{x}", "\\includegraphics{http://example.com/a.png}", "\\style{position:fixed}{x}"]) {
            let html = "";
            try { html = draw(tex); } catch { /* refused, and then the source is shown as text */ }
            // Only real tags count: the same words as escaped text are harmless.
            const tags = (html.match(/<[^>]*>/g) ?? []).join("");
            assert.doesNotMatch(tags, /<(img|script|a)\b|\shref=|\sdata-|\son\w+=|position:\s*fixed/i, tex);
        }
    });
}
