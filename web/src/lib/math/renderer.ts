/** Returns HTML for a formula, or throws. */
export type Draw = (tex: string) => string;

let loading: Promise<Draw> | undefined;

/**
 * Loads the renderer that `MATH_RENDERER` named when the page was built, once and only when a formula needs it.
 * The build leaves the other one out.
 */
export function loadRenderer(): Promise<Draw> {
    loading ??= (__MATH_RENDERER__ === "katex"
        ? Promise.all([import("./katex.ts"), import("katex/dist/katex.min.css")])
        : Promise.all([import("./temml.ts"), import("temml/dist/Temml-Local.css")])
    ).then(([{ draw }]) => draw).catch((err: unknown) => {
        loading = undefined; // the next text with a formula tries again
        throw err;
    });
    return loading;
}
