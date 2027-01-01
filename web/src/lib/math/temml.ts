import temml from "temml";

/** MathML, drawn by the browser with a math font of the reader's computer. Throws when it cannot read the formula. */
export const draw = (tex: string): string =>
    // The text comes from papers, so no links or styles of their own (trust) and no huge boxes (maxSize, in em).
    temml.renderToString(tex, { throwOnError: true, trust: false, maxSize: [20, 5] });
