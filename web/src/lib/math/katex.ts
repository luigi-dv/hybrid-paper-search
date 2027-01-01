import katex from "katex";

/** HTML that looks the same in every browser, with hidden MathML for screen readers. Throws when it cannot read the formula. */
export const draw = (tex: string): string =>
    // The text comes from papers, so no links or styles of their own (trust) and no huge boxes (maxSize, in em).
    katex.renderToString(tex, { throwOnError: true, trust: false, strict: false, maxSize: 5 });
