/**
 * The `Server-Timing` header: how long each stage took, in milliseconds. It is a web standard, so the
 * page can read it and every browser shows it in its developer tools.
 */
export function serverTiming(stages: Record<string, number>): string {
    return Object.entries(stages).map(([name, ms]) => `${name};dur=${ms}`).join(", ");
}
