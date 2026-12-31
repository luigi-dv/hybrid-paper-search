// Since April 2007: 2511.01234. Before: hep-th/9901001 or math.GT/0309136.
const ID = String.raw`(?<id>\d{2}(?:0[1-9]|1[0-2])\.\d{4,5}|(?<archive>[a-z]+(?:-[a-z]+)?)(?:\.[a-z]{2})?/(?<number>\d{7}))`;
const URL = String.raw`(?:https?://)?(?:www\.|export\.)?arxiv\.org/(?:abs|pdf|html)/`;
const DOI = String.raw`(?:(?:https?://)?(?:dx\.)?doi\.org/)?10\.48550/arxiv\.`;
const REFERENCE = new RegExp(String.raw`^(?:${URL}|${DOI}|arxiv:\s*)?${ID}(?:v\d+)?(?:\.pdf)?/?(?:[?#].*)?$`, "i");

/**
 * Finds the arXiv id, without version, in a link, a DOI or an id. Undefined when there is none.
 * Only the id is ever used: we never open an address that a user gave us.
 */
export function parseArxivId(source: string): string | undefined {
    const groups = REFERENCE.exec(source.trim())?.groups;
    // arXiv answers with the short form: math.GT/0309136 is math/0309136.
    return groups?.archive ? `${groups.archive.toLowerCase()}/${groups.number}` : groups?.id;
}
