import { createContext } from "svelte";

import { Problem, type Strategy } from "./api.ts";
import { ask, type Measured, type Source, type Status } from "./chat.ts";

const FIELDS = ["id", "question", "filters", "text", "sources", "strategy", "cited", "status", "problem", "measured"] as const;
export type SavedTurn = Pick<Turn, (typeof FIELDS)[number]>;

/** One question with its answer. */
export class Turn {
    text = $state("");
    sources = $state.raw<Source[] | undefined>();
    strategy = $state<Strategy>("hybrid");
    cited = $state.raw<number[]>([]);
    status = $state<Status | "writing" | "stopped" | "failed">("writing");
    problem = $state("");
    /** What the API measured. Only there after the end. */
    measured = $state.raw<Measured | undefined>();
    /** While it runs: milliseconds on the clock of this browser. */
    clock = $state({ now: 0, sources: 0, firstWord: 0 });
    readonly #stop = new AbortController();

    /** `filters` are the tags it was asked with. */
    constructor(readonly id: number, readonly question: string, readonly filters: Record<string, string> = {}) {}

    async run() {
        const start = performance.now();
        const now = () => performance.now() - start;
        const timer = setInterval(() => (this.clock.now = now()), 100);
        try {
            for await (const event of ask(this.question, this.filters, this.#stop.signal)) {
                if (event.type === "sources") {
                    this.sources = event.sources;
                    this.strategy = event.strategy;
                    this.clock.sources = now();
                } else if (event.type === "text") {
                    this.clock.firstWord ||= now();
                    this.text += event.text;
                } else {
                    const { cited, status, model, searchMs, firstWordMs, ms } = event;
                    this.cited = cited;
                    this.measured = { model, searchMs, firstWordMs, ms };
                    this.status = status;
                }
            }
            // The connection closed before the end.
            if (this.status === "writing") this.status = "interrupted";
        } catch (err) {
            if (this.#stop.signal.aborted) this.status = "stopped";
            else if (this.sources) this.status = "interrupted";
            else {
                this.status = "failed";
                this.problem = err instanceof Problem ? err.message : "Something went wrong. Ask again.";
            }
        } finally {
            clearInterval(timer);
        }
    }

    stop() {
        this.#stop.abort();
    }

    save(): SavedTurn {
        return Object.fromEntries(FIELDS.map((name) => [name, this[name]])) as unknown as SavedTurn;
    }

    static restore({ id, question, filters, ...rest }: SavedTurn): Turn {
        const turn = Object.assign(new Turn(id, question, filters), rest);
        // Leaving the page ended it.
        if (turn.status === "writing") turn.status = "interrupted";
        return turn;
    }
}

/** The questions of this browser tab. */
export class Conversation {
    turns = $state.raw<Turn[]>([]);
    /** The question that is being typed. */
    draft = $state("");
    current = $derived(this.turns.at(-1));
    writing = $derived(this.current?.status === "writing");

    /** Undefined when there is nothing to ask, or an answer is still being written. */
    ask(filters: Record<string, string>, question = this.draft): Turn | undefined {
        if (this.writing || !question.trim()) return undefined;
        const turn = new Turn((this.current?.id ?? 0) + 1, question.trim(), filters);
        this.turns = [...this.turns, turn];
        this.draft = "";
        void turn.run();
        return turn;
    }

    clear() {
        this.current?.stop();
        this.turns = [];
    }
}

// In a context and not in a module, so that it can never be shared between visitors.
export const [useConversation, setConversation] = createContext<Conversation>();
