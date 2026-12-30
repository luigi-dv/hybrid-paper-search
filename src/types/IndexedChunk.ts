/** A chunk as the in-memory index keeps it. */
export interface IndexedChunk {
    /** bigint in PostgreSQL, which `pg` returns as a string */
    chunkId: string;
    arxivId: string;
    title: string;
    content: string;
    authors: string[];
    /** See `nameWords`. */
    authorWords: string[];
    categories: string[];
    publishedDate: string;
}
