/** The words of names, lowercase and without accents: "Kurt Gödel" gives kurt and godel. */
export function nameWords(names: string | string[]): string[] {
    const text = [names].flat().join(" ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    return [...new Set(text.match(/[\p{L}\p{N}]+/gu) ?? [])];
}
