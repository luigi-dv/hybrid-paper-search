/** A stretch of plain text, or a formula with the source to show when it cannot be drawn. */
export type Piece = { text: string } | { tex: string; source: string };

// "$x$" or "$$x$$". A formula never runs over a paragraph, and "\$" is a dollar sign.
const DOLLARS = /(?<![\\$])(\$\$?)((?:\\[^]|(?!\n\n)[^$\\])+)\1(?!\$)/y;

/** Tells formulas from amounts of money: "$5 and $10" is not one. */
function isFormula(tex: string, next: string): boolean {
    if (!tex.trim()) return false;
    if (/[\\^_{}]/.test(tex)) return true;
    // Without LaTeX signs: no space inside the dollars, no number after them, and no words after an amount.
    return tex === tex.trim() && !/\d/.test(next) && !/^\d.*\s\p{L}{2,}/su.test(tex);
}

/** Cuts a text from arXiv into plain text and formulas. Joined again, the pieces give the same text. */
export function piecesOf(text: string): Piece[] {
    const pieces: Piece[] = [];
    let plain = 0; // where the plain text before the next formula starts
    for (let at = text.indexOf("$"); at !== -1; at = text.indexOf("$", at)) {
        DOLLARS.lastIndex = at;
        const [source, , tex] = DOLLARS.exec(text) ?? [];
        if (source === undefined || tex === undefined || !isFormula(tex, text.charAt(at + source.length))) {
            at += 1;
            continue;
        }
        if (at > plain) pieces.push({ text: text.slice(plain, at) });
        pieces.push({ tex: tex.trim(), source });
        at += source.length;
        plain = at;
    }
    if (plain < text.length) pieces.push({ text: text.slice(plain) });
    return pieces;
}
