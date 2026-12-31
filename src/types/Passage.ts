/** The piece of a full text that fits a query best, with what is needed to credit it. */
export interface Passage {
    arxivId: string;
    /** How the paper calls the section or caption: "Section 4.2", "Figure 3". Null when it has no number. */
    label: string | null;
    heading: string;
    text: string;
    /** The exact place on arXiv's page, in the version we read. */
    url: string;
    /** As the page shows it, e.g. "CC BY 4.0" */
    license: string;
}
