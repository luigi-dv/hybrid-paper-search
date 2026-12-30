import { ask, ChatError, type Source, type Status } from "./chat";

/** One question with its answer. Lives in this browser tab only. */
export class Turn {
    text = $state("");
    sources = $state.raw<Source[] | undefined>();
    cited = $state.raw<number[]>([]);
    status = $state<Status | "writing" | "stopped" | "failed">("writing");
    problem = $state("");
    readonly #stop = new AbortController();

    constructor(readonly id: number, readonly question: string) {}

    async run() {
        try {
            for await (const event of ask(this.question, this.#stop.signal)) {
                if (event.type === "sources") this.sources = event.sources;
                if (event.type === "text") this.text += event.text;
                if (event.type === "done") {
                    this.cited = event.cited;
                    this.status = event.status;
                }
            }
            // The connection closed before the end.
            if (this.status === "writing") this.status = "interrupted";
        } catch (err) {
            if (this.#stop.signal.aborted) this.status = "stopped";
            else if (this.sources) this.status = "interrupted";
            else {
                this.status = "failed";
                this.problem = err instanceof ChatError ? err.message : "No connection to the server. Check that it is running, then ask again.";
            }
        }
    }

    stop() {
        this.#stop.abort();
    }
}
