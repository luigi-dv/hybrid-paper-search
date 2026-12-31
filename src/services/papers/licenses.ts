import { ARXIV_RECORDS_TIMEOUT_MS, ARXIV_RECORDS_URL, recordParser } from "@/constants";

import { ArxivError, askArxiv } from ".";

/** arXiv id -> the address of its license, or "none" when arXiv lists none. */
export type Licenses = Map<string, string>;

/** Anyone may share and adapt these, also for money, when they name the authors. */
const OPEN = /^https?:\/\/creativecommons\.org\/licenses\/by(-sa)?\/\d\.\d\/?$/;

/** Whether we may store and show the full text. Anything we do not know is a no. */
export function allowsFullText(license: string | null | undefined): boolean {
    return OPEN.test(license ?? "");
}

/** The same rule for the short name on the page of a paper, such as "CC BY 4.0". */
export function isOpenName(name: string): boolean {
    return /^CC BY(-SA)? \d\.\d$/.test(name);
}

/** Undefined when arXiv does not have this paper. */
export async function fetchLicense(arxivId: string): Promise<string | undefined> {
    const { licenses } = await ask({
        verb: "GetRecord", metadataPrefix: "arXiv", identifier: `oai:arXiv.org:${arxivId}`,
    });
    return licenses.get(arxivId);
}

/** The licenses of every arXiv paper that is new or changed since this day, page by page. */
export async function* listLicenses(since: string): AsyncGenerator<Licenses> {
    let params: Record<string, string> = { verb: "ListRecords", metadataPrefix: "arXiv", from: since };
    while (true) {
        const { licenses, next } = await ask(params);
        yield licenses;
        if (!next) return;
        params = { verb: "ListRecords", resumptionToken: next };
    }
}

interface RawRecord {
    /** Missing when the paper was deleted. */
    metadata?: { arXiv?: { id: string; license?: string } };
}

async function ask(params: Record<string, string>): Promise<{ licenses: Licenses; next: string | undefined }> {
    const res = await askArxiv(ARXIV_RECORDS_URL, params, ARXIV_RECORDS_TIMEOUT_MS);
    const answer = res.ok ? recordParser.parse(await res.text())["OAI-PMH"] : undefined;
    if (!answer) throw new ArxivError(res.status);
    if (answer.error && !["idDoesNotExist", "noRecordsMatch"].includes(answer.error.code)) {
        throw new Error(`arXiv refused the request: ${answer.error.code}`);
    }

    const result = answer.GetRecord ?? answer.ListRecords;
    const records: RawRecord[] = result?.record ?? [];
    const licenses: Licenses = new Map();
    for (const { metadata } of records) {
        if (metadata?.arXiv) licenses.set(metadata.arXiv.id, metadata.arXiv.license || "none");
    }
    return { licenses, next: result?.resumptionToken || undefined };
}
