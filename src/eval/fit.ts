import { mean } from "@/eval/metrics";
import type { RouterModel, Signals, Strategy } from "@/types";

export const STRATEGIES: Strategy[] = ["bm25", "dense", "hybrid"];

/** One training query: its signals and the nDCG each strategy got. */
export interface Example {
    signals: Signals;
    scores: Record<Strategy, number>;
}

/** Keeps the weights small, so that noise in the training queries counts less. */
const RIDGE = 0.1;

/**
 * Fits one linear model per strategy that predicts its nDCG from the signals.
 *
 * It does not predict which strategy wins: hybrid is often a close second, so a
 * model of the winner underrates it and scores worse than always using hybrid.
 */
export function fitRouter(examples: Example[], features: string[]): RouterModel {
    const column = (name: string) => examples.map((e) => e.signals[name] ?? 0);
    const means = features.map((name) => mean(column(name)));
    const scale = features.map((name, f) => {
        const variance = mean(column(name).map((v) => (v - (means[f] ?? 0)) ** 2));
        return Math.sqrt(variance) || 1; // a constant signal must not divide by 0
    });
    const rows = examples.map(({ signals }) =>
        features.map((name, f) => ((signals[name] ?? 0) - (means[f] ?? 0)) / (scale[f] ?? 1)),
    );

    // The signals are centred, so the bias is the strategy's average score.
    const matrix = features.map((_, a) =>
        features.map((_, b) => mean(rows.map((r) => (r[a] ?? 0) * (r[b] ?? 0))) + (a === b ? RIDGE : 0)),
    );
    const fit = (strategy: Strategy) => {
        const scores = examples.map((e) => e.scores[strategy]);
        const bias = mean(scores);
        const target = features.map((_, a) =>
            mean(rows.map((r, i) => (r[a] ?? 0) * ((scores[i] ?? 0) - bias))),
        );
        return { bias, weights: solve(matrix, target) };
    };

    const strategies = { bm25: fit("bm25"), dense: fit("dense"), hybrid: fit("hybrid") };
    const fallback = STRATEGIES.reduce((a, b) => (strategies[b].bias > strategies[a].bias ? b : a));
    return { features, mean: means, scale, strategies, fallback };
}

/** Solves matrix * x = target with Gaussian elimination. RIDGE keeps the diagonal above 0. */
function solve(matrix: number[][], target: number[]): number[] {
    const rows = matrix.map((row, i) => [...row, target[i] ?? 0]);
    const at = (r: number, c: number) => rows[r]?.[c] ?? 0;
    for (let c = 0; c < rows.length; c++) {
        for (let r = c + 1; r < rows.length; r++) {
            const factor = at(r, c) / at(c, c);
            rows[r] = (rows[r] ?? []).map((value, k) => value - factor * at(c, k));
        }
    }
    const x: number[] = target.map(() => 0);
    for (let r = rows.length - 1; r >= 0; r--) {
        const known = x.reduce((sum, value, c) => (c > r ? sum + at(r, c) * value : sum), 0);
        x[r] = (at(r, rows.length) - known) / at(r, r);
    }
    return x;
}
