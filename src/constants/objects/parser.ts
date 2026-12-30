import { XMLParser } from "fast-xml-parser";

export const parser = new XMLParser({
    // Only <category term="cs.IR"/>. Everything else is in the elements.
    ignoreAttributes: (name) => name !== "term",
    attributeNamePrefix: "",
    // Without this, a feed with one entry (or a paper with one author) is parsed
    // as an object instead of an array of one element.
    isArray: (tagName) => ["entry", "author", "category"].includes(tagName),
});
