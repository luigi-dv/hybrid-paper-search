import type { RouterModel, Signals, Strategy } from "@/types";

/**
 * Chooses how to answer a query, before any retrieval: predicts a score for each
 * strategy (bias + dot product) and returns the highest. A tie goes to the fallback.
 *
 * Used by the evaluation only. It did not beat weighted fusion, so the API does
 * not call it (see docs/DESIGN.md, D25).
 */
export function chooseStrategy(signals: Signals, model: RouterModel): Strategy {
    const values = model.features.map((name, f) => {
        const value = signals[name];
        // Counting it as 0 would hide a spelling mistake in a feature name.
        if (value === undefined) throw new Error(`Missing signal: ${name}`);
        return (value - (model.mean[f] ?? 0)) / (model.scale[f] ?? 1);
    });
    const predict = (strategy: Strategy) => {
        const { bias, weights } = model.strategies[strategy];
        return values.reduce((sum, value, f) => sum + value * (weights[f] ?? 0), bias);
    };

    let best = model.fallback;
    for (const strategy of ["bm25", "dense", "hybrid"] as const) {
        if (predict(strategy) > predict(best)) best = strategy;
    }
    return best;
}
