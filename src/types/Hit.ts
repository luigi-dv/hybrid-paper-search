/** One retrieved document inside a ranking, best first. */
export interface Hit {
    /** The document's position in the indexed list. */
    doc: number;
    /** Higher is better. Scores of different methods are not comparable. */
    score: number;
}
