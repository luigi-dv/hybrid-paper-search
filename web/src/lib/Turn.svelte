<script lang="ts">
    import { pieces } from "./chat";
    import type { Turn } from "./turns.svelte";

    let { turn }: { turn: Turn } = $props();

    /** The source under the pointer, marked in the text and in the list. */
    let marked = $state<number>();

    const writing = $derived(turn.status === "writing");
    const parts = $derived(pieces(turn.text.trimEnd(), turn.sources?.length ?? 0));
    const note = $derived(
        {
            writing: !turn.sources ? "Searching the papers" : !turn.text ? "Reading the papers" : "",
            answered: "",
            unsourced: "This answer names no source. Check it in the papers before you use it.",
            no_answer: turn.sources?.length
                ? "The papers found do not answer this. They may still be worth a look."
                : "No paper matches this question. Try other words.",
            search_only: "Written answers are not available right now. These papers match your question.",
            interrupted: "The answer stopped before the end. Ask again to get all of it.",
            stopped: "You stopped this answer.",
            failed: turn.problem,
        }[turn.status],
    );

    const authors = (names: string[]) => (names.length > 3 ? `${names[0]} and ${names.length - 1} others` : names.join(", "));
    const mark = (number?: number) => ({
        onpointerenter: () => (marked = number),
        onpointerleave: () => (marked = undefined),
        onfocusin: () => (marked = number),
        onfocusout: () => (marked = undefined),
    });
</script>

<article aria-busy={writing}>
    <h2>{turn.question}</h2>

    <div class="answer">
        {#if turn.text}
            <p class="text">{#each parts as part, i (i)}{#if "cite" in part}<a
                class={["cite", { marked: marked === part.cite }]} href="#source-{turn.id}-{part.cite}"
                aria-label="Source {part.cite}" {...mark(part.cite)}>{part.cite}</a>{:else}{part.text}{/if}{/each}</p>
        {/if}
        <p class={["note", { busy: writing }]} role="status">{note}</p>
    </div>

    {#if turn.sources?.length}
        <ol aria-label="Papers found">
            {#each turn.sources as source (source.number)}
                <li
                    id="source-{turn.id}-{source.number}" {...mark(source.number)}
                    class={{ marked: marked === source.number, unused: turn.cited.length > 0 && !turn.cited.includes(source.number) }}
                >
                    <span class="number" aria-hidden="true">{source.number}</span>
                    <div>
                        <a href={source.url} target="_blank" rel="noreferrer">{source.title}</a>
                        <p>{authors(source.authors)}{source.publishedDate ? `, ${source.publishedDate.slice(0, 4)}` : ""}</p>
                    </div>
                </li>
            {/each}
        </ol>
    {/if}
</article>

<style>
    article {
        display: grid;
        grid-template-columns: minmax(0, 38rem) minmax(0, 20rem);
        column-gap: 4rem;
        align-items: start;
        padding-block: 2.5rem;
    }
    h2 {
        grid-column: 1 / -1;
        max-width: 38rem;
        margin: 0 0 1.25rem;
        font-size: 1.75rem;
        font-weight: 600;
        line-height: 1.2;
        text-wrap: balance;
        overflow-wrap: anywhere;
    }
    .text {
        margin: 0 0 1rem;
        font-size: 1.1875rem;
        line-height: 1.65;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    .cite {
        margin-inline: 0.12em;
        padding: 0.05em 0.4em;
        font: 600 0.75em/1 var(--ui);
        color: var(--ink);
        text-decoration: none;
        background: var(--marker-soft);
    }
    .cite.marked,
    li.marked .number {
        background: var(--marker);
    }
    .note {
        margin: 0;
        font-family: var(--ui);
        color: var(--graphite);
    }
    .note:empty {
        display: none;
    }
    .busy::after {
        content: "…";
    }
    ol {
        margin: 0;
        padding: 0;
        list-style: none;
        font: 0.9375rem/1.4 var(--ui);
    }
    li {
        display: grid;
        grid-template-columns: 1.6rem 1fr;
        gap: 0.75rem;
        padding-bottom: 1.1rem;
        scroll-margin-block: 1rem 9rem;
    }
    .number {
        align-self: start;
        font-weight: 600;
        text-align: center;
        background: var(--marker-soft);
    }
    li a {
        color: var(--link);
        text-underline-offset: 0.18em;
        text-decoration-thickness: 1px;
    }
    li p {
        margin: 0.2rem 0 0;
        color: var(--graphite);
    }
    .unused .number {
        background: none;
    }
    li:target .number {
        background: var(--marker);
    }
    @media (max-width: 60rem) {
        article {
            grid-template-columns: minmax(0, 38rem);
            row-gap: 1.5rem;
        }
    }
</style>
