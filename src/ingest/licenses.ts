import { LICENSE_LIST_DAYS, LICENSE_LIST_MIN } from "@/constants";
import type { Licenses } from "@/services/papers/licenses";

interface Arxiv {
    list: (since: string) => AsyncIterable<Licenses>;
    find: (arxivId: string) => Promise<string | undefined>;
}

/**
 * Looks up the license of these papers. Each answer is saved at once, so after a failure the next
 * run continues where this one stopped. Returns the papers that arXiv does not have.
 */
export async function fillLicenses(
    papers: { arxivId: string; publishedDate: string }[],
    { list, find }: Arxiv,
    save: (found: Licenses) => Promise<void>,
    now = new Date(),
): Promise<string[]> {
    const left = new Set(papers.map((paper) => paper.arxivId));

    const firstDay = new Date(now.getTime() - LICENSE_LIST_DAYS * 86_400_000).toISOString().slice(0, 10);
    const recent = papers.filter((paper) => paper.publishedDate >= firstDay);
    if (recent.length >= LICENSE_LIST_MIN) {
        const waiting = new Set(recent.map((paper) => paper.arxivId));
        const since = recent.map((paper) => paper.publishedDate).sort()[0]!;
        for await (const page of list(since)) {
            const found = new Map([...page].filter(([arxivId]) => left.has(arxivId)));
            if (found.size > 0) await save(found);
            for (const arxivId of found.keys()) {
                left.delete(arxivId);
                waiting.delete(arxivId);
            }
            if (waiting.size === 0) break;
        }
    }

    const missing: string[] = [];
    for (const arxivId of left) {
        const license = await find(arxivId);
        if (license === undefined) missing.push(arxivId);
        else await save(new Map([[arxivId, license]]));
    }
    return missing;
}
