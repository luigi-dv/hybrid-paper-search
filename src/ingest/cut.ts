import { PASSAGE_LENGTH } from "@/constants";

/**
 * Cuts a section into passages of at most `max` characters. It keeps paragraphs whole when they fit, then
 * sentences, then words. Nothing is lost or repeated.
 */
export function cut(text: string, max = PASSAGE_LENGTH): string[] {
    return pack(text.split("\n\n"), "\n\n", max, (paragraph) =>
        pack(paragraph.split(/(?<=[.!?])\s+/), " ", max, (sentence) =>
            pack(sentence.split(/\s+/), " ", max, (word) => word.match(new RegExp(`.{1,${max}}`, "gsu")) ?? [])));
}

/** Joins neighbours while they fit. A piece that is too long alone is cut by `smaller`. */
function pack(pieces: string[], between: string, max: number, smaller: (piece: string) => string[]): string[] {
    const packed: string[] = [];
    let open = false; // whether the last one can take more
    for (const piece of pieces.filter(Boolean)) {
        const last = packed.at(-1);
        if (piece.length > max) {
            packed.push(...smaller(piece));
            open = false;
        } else if (open && last !== undefined && last.length + between.length + piece.length <= max) {
            packed[packed.length - 1] = last + between + piece;
        } else {
            packed.push(piece);
            open = true;
        }
    }
    return packed;
}
