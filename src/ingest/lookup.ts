import { parseArxivId } from "@/helpers";
import type { Paper } from "@/types";

interface Lookup {
    /** Asks arXiv for these papers. The ones that do not exist are missing from the answer. */
    find: (arxivIds: string[]) => Promise<Paper[]>;
    /** Hands the papers to the workers of every region. */
    publish: (papers: Paper[]) => Promise<void>;
    markNotFound: (arxivIds: string[]) => Promise<void>;
}

/** Reads a queue message: one arXiv id. */
export function parseLookup(body: string): string {
    const arxivId = parseArxivId(body);
    if (arxivId === undefined) throw new Error("not an arXiv id");
    return arxivId;
}

/** Checks a batch of ids with one request to arXiv. Safe to repeat. */
export async function lookUp(arxivIds: string[], { find, publish, markNotFound }: Lookup) {
    const papers = await find([...new Set(arxivIds)]);
    const found = new Set(papers.map((paper) => paper.arxivId));
    const missing = arxivIds.filter((id) => !found.has(id));
    await publish(papers);
    await markNotFound(missing);
    return { found: papers.length, missing: missing.length };
}
