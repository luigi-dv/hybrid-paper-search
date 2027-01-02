import { SENTENCE_MIN_SCORE } from "@/constants";
import type { MlClient } from "@/services/ml";

/** Where a sentence starts and ends in its text, like the arguments of `slice`. */
export interface Span { start: number; end: number }

// The end of a sentence, with the quotes and brackets that close with it, or of a paragraph.
const ENDS = /[.!?]["'”’)\]]*\s+|\n\n+/gu;
const STARTS = /^[\p{Lu}\p{N}$"'“‘([\\]/u;
// "et al. (2020)", "Fig. 3", "J. Smith"
const SHORT_FORM = /(?:^|[\s(])(?:al|e\.g|i\.e|cf|vs|resp|approx|[Ff]igs?|[Ee]qs?|[Ss]ecs?|[Tt]abs?|[Rr]efs?|\p{Lu})\.$/u;
const FORMULA = /\$[^$]+\$/g;
// Shorter ones, such as "See below.", say too little to be shown alone.
const MIN_LENGTH = 20;
/** As many as the ML service takes at once. 10 results have at most about 50, and a search returns at most 50 results. */
const MAX_SENTENCES = 300;

/** The sentences of a text from a paper. Formulas are never cut. */
export function sentencesOf(text: string): Span[] {
    const formulas = [...text.matchAll(FORMULA)].map((m) => ({ start: m.index, end: m.index + m[0].length }));
    const spans: Span[] = [];
    let start = 0;
    const add = (end: number) => {
        const sentence = text.slice(start, end);
        const from = start + sentence.length - sentence.trimStart().length;
        const to = start + sentence.trimEnd().length;
        if (to - from >= MIN_LENGTH) spans.push({ start: from, end: to });
        start = end;
    };
    for (const match of text.matchAll(ENDS)) {
        const end = match.index + match[0].length;
        if (formulas.some((f) => f.start < match.index && match.index < f.end)) continue;
        const paragraph = match[0].startsWith("\n");
        if (!paragraph && (!STARTS.test(text.slice(end)) || SHORT_FORM.test(text.slice(Math.max(0, match.index - 10), match.index + 1)))) continue;
        add(end);
    }
    add(text.length);
    return spans;
}

/**
 * The sentence closest to the query in each text. A text is left out when none is close enough, and when it has only one
 * sentence, because then there is nothing to choose.
 */
export async function closestSentences<T extends { text: string }>(ml: MlClient, query: string, texts: T[]): Promise<(Span & { of: T })[]> {
    const wanted: { of: T; spans: Span[] }[] = [];
    let count = 0;
    for (const of of texts) {
        const spans = sentencesOf(of.text);
        if (spans.length < 2) continue;
        if ((count += spans.length) > MAX_SENTENCES) break;
        wanted.push({ of, spans });
    }
    if (wanted.length === 0) return [];
    const scores = await ml.sentences(query, wanted.flatMap(({ of, spans }) => spans.map(({ start, end }) => of.text.slice(start, end))));
    let at = 0;
    return wanted.flatMap(({ of, spans }) => {
        const own = scores.slice(at, (at += spans.length));
        const score = Math.max(...own);
        const best = spans[own.indexOf(score)];
        return best && score >= SENTENCE_MIN_SCORE ? [{ of, ...best }] : [];
    });
}
