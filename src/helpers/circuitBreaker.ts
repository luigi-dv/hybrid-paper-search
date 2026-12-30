export class CircuitOpenError extends Error {
    constructor() {
        super("skipped: the service failed several times in a row");
    }
}

interface Options {
    /** This many outages in a row open the circuit. */
    failures: number;
    /** How long calls are skipped before one is let through to try again. */
    cooldownMs: number;
    /** False for errors that do not mean the service is down. */
    isOutage?: (err: unknown) => boolean;
    now?: () => number;
}

/**
 * Stops calling a service that keeps failing, so a request does not wait for a
 * timeout that is almost certain. After the cooldown a single call tries again:
 * success closes the circuit, failure starts another cooldown.
 */
export class CircuitBreaker {
    private outages = 0;
    private skipUntil = 0;

    constructor(private readonly options: Options) {}

    async run<T>(work: () => Promise<T>): Promise<T> {
        const { failures, cooldownMs, isOutage = () => true, now = Date.now } = this.options;
        if (this.outages >= failures) {
            if (now() < this.skipUntil) throw new CircuitOpenError();
            // This call is the trial. The others keep being skipped until it ends.
            this.skipUntil = now() + cooldownMs;
        }
        try {
            const result = await work();
            this.outages = 0;
            return result;
        } catch (err) {
            if (isOutage(err)) {
                this.outages++;
                this.skipUntil = now() + cooldownMs;
            } else {
                this.outages = 0;
            }
            throw err;
        }
    }
}
