/** One section of a paper, or one caption. */
export interface PaperPart {
    kind: "section" | "caption";
    /** How the paper calls it: "Section 4.2", "Figure 3". Null when it has no number. */
    label: string | null;
    /** "Results > Ablation". For a caption, the section it is in. */
    heading: string;
    /** Where it is on the page. */
    anchor: string | null;
    content: string;
}

export interface FullText {
    arxivId: string;
    version: number;
    /** As the page shows it, e.g. "CC BY 4.0" */
    license: string;
    /** In reading order */
    parts: PaperPart[];
}

/** What came of asking for a full text. See migrations/007_full_text.sql. */
export type FullTextResult =
    | { status: "no_page" }
    | { status: "stored" | "not_open" | "unreadable"; version: number; license: string; parts: PaperPart[] };
