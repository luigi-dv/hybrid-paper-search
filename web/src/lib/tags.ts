import { call, type Fetch } from "./api.ts";

/** What a search can be narrowed down to. A search has at most one tag of each kind. */
export type Kind = "author" | "topic" | "year";

/** The parts of the page address that belong to each kind. */
export const NAMES: Record<Kind, readonly string[]> = {
    author: ["authorName", "author"],
    topic: ["category"],
    year: ["yearFrom", "yearTo"],
};
export const KINDS = Object.keys(NAMES) as Kind[];

export interface Tag { kind: Kind; label: string }

/** One line of the list. `set` is what it puts into the address. */
export interface Option { key: string; label: string; detail: string; set: Record<string, string> }

/** A tag that is being typed: "agents @wei ch" is the author "wei ch", from position 7. */
export interface Typing { kind: Kind; typed: string; start: number; end: number; byName: boolean }

/** Finds the tag in front of the caret. "@" counts only at the start of a word, and not with a space after it. */
export function typingAt(text: string, caret: number): Typing | undefined {
    const match = /^(.*?(?:^|\s))(@(?!\s)|(author|topic|year):)(.*)$/is.exec(text.slice(0, caret));
    if (!match) return undefined;
    const [, before = "", , name, typed = ""] = match;
    return { kind: (name?.toLowerCase() as Kind | undefined) ?? "author", typed: typed.trim(), start: before.length, end: caret, byName: name !== undefined };
}

/** The text without the tag that was typed in it. */
export const without = (text: string, { start, end }: Typing): string =>
    [text.slice(0, start), text.slice(end)].map((part) => part.trim()).filter(Boolean).join(" ");

/** Which tags the page address holds. */
export function tagsOf(params: Pick<URLSearchParams, "get">): Tag[] {
    const value = (name: string) => params.get(name)?.trim() || undefined;
    const words = value("author"), from = value("yearFrom"), to = value("yearTo");
    const labels: Record<Kind, string | undefined> = {
        // `author` comes from older links: every name with these words.
        author: value("authorName") ?? (words && `any “${words}”`),
        topic: value("category"),
        year: from && to ? (from === to ? from : `${from} to ${to}`) : from ? `${from} or later` : to && `${to} or earlier`,
    };
    return KINDS.flatMap((kind) => (labels[kind] ? [{ kind, label: labels[kind] }] : []));
}

/** The address with one tag set, or taken away when `set` is missing. The number of results starts again. */
export function withTag(params: Pick<URLSearchParams, "toString">, kind: Kind, set: Record<string, string> = {}): URLSearchParams {
    const next = new URLSearchParams(String(params));
    for (const name of [...NAMES[kind], "limit"]) next.delete(name);
    for (const [name, value] of Object.entries(set)) next.set(name, value);
    return next;
}

/** The tags of the page address as the API takes them, without the words. */
export function filtersOf(params: Pick<URLSearchParams, "get">): Record<string, string> {
    return Object.fromEntries(KINDS.flatMap((kind) => NAMES[kind]).flatMap((name) => {
        const value = params.get(name)?.trim();
        return value ? [[name, value]] : [];
    }));
}

/** The words of a name, compared as the API does it: without accents and capitals. */
const words = (name: string): string[] =>
    [...new Set(name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];

/** Some lists of authors contain a lone ":", which nobody can search for. */
export const isName = (name: string): boolean => words(name).length > 0;

/** Whether the filters ask for this author. */
export function isAsked(name: string, { author, authorName }: Record<string, string>): boolean {
    if (!author && !authorName) return false;
    const own = words(name);
    return (!authorName || own.join(" ") === words(authorName).join(" ")) && words(author ?? "").every((word) => own.includes(word));
}

/** At most 3 authors, or the first one. An author that the filters ask for is never left out. */
export const shortList = (authors: string[], filters: Record<string, string>): string[] =>
    authors.length <= 3 ? authors : authors.filter((name, i) => i === 0 || isAsked(name, filters));

const FIRST_YEAR = 1900, LAST_YEAR = 2100; // what the API takes

/** Years need no question to the API, and we do not claim that there are papers from them. */
export function yearOptions(typed: string, thisYear: number): Option[] {
    const [, from, to] = /^(\d{4})(?:\s*(?:-|–|to)\s*(\d{4}))?$/.exec(typed) ?? [];
    const possible = (year: string) => Number(year) >= FIRST_YEAR && Number(year) <= LAST_YEAR;
    const only = (year: string): Option => ({ key: year, label: year, detail: "", set: { yearFrom: year, yearTo: year } });
    if (from && to) {
        if (!possible(from) || !possible(to) || from > to) return [];
        return [from === to ? only(from) : { key: `${from}-${to}`, label: `${from} to ${to}`, detail: "", set: { yearFrom: from, yearTo: to } }];
    }
    if (from) {
        if (!possible(from)) return [];
        return [
            only(from),
            { key: `${from}-`, label: `${from} or later`, detail: "", set: { yearFrom: from } },
            { key: `-${from}`, label: `${from} or earlier`, detail: "", set: { yearTo: from } },
        ];
    }
    return Array.from({ length: 5 }, (_, i) => String(thisYear - i)).filter((year) => year.startsWith(typed)).map(only);
}

const papers = (n: number) => `${n} ${n === 1 ? "paper" : "papers"}`;

/** What the typed text can become. Authors and topics are only those that we have papers of. */
export async function optionsFor(fetch: Fetch, { kind, typed }: Pick<Typing, "kind" | "typed">, signal: AbortSignal): Promise<Option[]> {
    if (kind === "year") return yearOptions(typed, new Date().getFullYear());
    const path = kind === "author" ? "authors" : "categories";
    const res = await call(fetch, `/suggest/${path}?${new URLSearchParams({ q: typed.slice(0, 100) })}`, { signal });
    const { suggestions } = (await res.json()) as { suggestions: { id?: string; name: string; papers: number }[] };
    return suggestions.map(({ id, name, papers: count }): Option => id === undefined
        ? { key: name, label: name, detail: papers(count), set: { authorName: name } }
        : { key: id, label: name, detail: `${id}, ${papers(count)}`, set: { category: id } });
}
