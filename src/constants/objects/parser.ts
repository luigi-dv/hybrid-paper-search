import { XMLParser } from "fast-xml-parser";

export const parser = new XMLParser({
    // Only <category term="cs.IR"/>. Everything else is in the elements.
    ignoreAttributes: (name) => name !== "term",
    attributeNamePrefix: "",
    // Without this, a feed with one entry (or a paper with one author) is parsed
    // as an object instead of an array of one element.
    isArray: (tagName) => ["entry", "author", "category"].includes(tagName),
});

/** For the arXiv service that gives licenses. */
export const recordParser = new XMLParser({
    ignoreAttributes: (name) => name !== "code",
    attributeNamePrefix: "",
    // Otherwise the id "2612.43880" becomes the number 2612.4388, which is no paper.
    parseTagValue: false,
    isArray: (tagName) => tagName === "record",
});
