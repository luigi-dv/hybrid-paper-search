export interface RawEntry {
    id: string;
    title: string;
    summary: string;
    published: string;
    updated?: string;
    author?: { name: string }[];
    category?: { term: string }[];
    "arxiv:primary_category"?: { term: string };
    "arxiv:doi"?: string;
    "arxiv:journal_ref"?: string;
}
