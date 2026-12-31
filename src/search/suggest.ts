import { CATEGORY_NAMES } from "@/constants";
import { nameWords } from "@/helpers";
import type { IndexedChunk } from "@/types";

/** One name. arXiv has names and not people, so two people with the same name are one author here. */
export interface Author {
    /** The most common spelling. */
    name: string;
    /** Every spelling, exactly as stored: "Kurt Gödel" and "Kurt Godel". */
    spellings: string[];
    words: string[];
    papers: number;
}

export interface Category { id: string; name: string; words: string[]; papers: number }

const mostFirst = (a: { name: string; papers: number }, b: { name: string; papers: number }) =>
    b.papers - a.papers || a.name.localeCompare(b.name, "en");

export function isSameName(words: string[], name: string): boolean {
    return words.join(" ") === nameWords(name).join(" ");
}

export function authorsOf(chunks: IndexedChunk[]): Author[] {
    const found = new Map<string, { words: string[]; papers: Set<string>; spellings: Map<string, number> }>();
    for (const { chunkId, authors } of chunks) {
        for (const name of authors) {
            const words = nameWords(name);
            const key = words.join(" ");
            if (key === "") continue;
            let author = found.get(key);
            if (author === undefined) found.set(key, author = { words, papers: new Set(), spellings: new Map() });
            author.papers.add(chunkId); // a name can stand twice on one paper
            author.spellings.set(name, (author.spellings.get(name) ?? 0) + 1);
        }
    }
    return Array.from(found.values(), ({ words, papers, spellings }) => {
        const names = [...spellings].sort((a, b) => b[1] - a[1]).map(([name]) => name);
        return { name: names[0]!, spellings: names, words, papers: papers.size };
    }).sort(mostFirst);
}

export function categoriesOf(chunks: IndexedChunk[]): Category[] {
    const papers = new Map<string, number>();
    for (const id of chunks.flatMap(({ categories }) => [...new Set(categories)])) papers.set(id, (papers.get(id) ?? 0) + 1);
    return Array.from(papers, ([id, count]) => {
        const name = CATEGORY_NAMES[id] ?? id;
        return { id, name, words: nameWords(name), papers: count };
    }).sort(mostFirst);
}

/** Those with a word that starts with each typed word, in any order. Whole words come first: "li" gives Li before Liam. */
export function suggest<T extends { words: string[] }>(all: T[], typed: string, limit: number): T[] {
    const words = nameWords(typed);
    if (words.length === 0) return typed.trim() === "" ? all.slice(0, limit) : [];
    const fits = all.filter((one) => words.every((word) => one.words.some((other) => other.startsWith(word))));
    const isWhole = (one: T) => words.every((word) => one.words.includes(word));
    return [...fits.filter(isWhole), ...fits.filter((one) => !isWhole(one))].slice(0, limit);
}
