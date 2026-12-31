/** Runs `work` and adds its duration in milliseconds to `timings[stage]`, also when it fails. */
export async function timed<T>(
    timings: Record<string, number>,
    stage: string,
    work: () => T | Promise<T>,
): Promise<T> {
    const start = performance.now();
    try {
        return await work();
    } finally {
        timings[stage] = Math.round((performance.now() - start) * 100) / 100;
    }
}
