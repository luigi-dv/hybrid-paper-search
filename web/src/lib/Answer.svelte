<script lang="ts">
    import { pieces } from "./chat";
    import type { Turn } from "./conversation.svelte";
    import PaperItem from "./PaperItem.svelte";
    import Stages from "./Stages.svelte";
    import { answerStages, duration, measuredStages } from "./stages";

    let { turn }: { turn: Turn } = $props();

    const writing = $derived(turn.status === "writing");
    const parts = $derived(pieces(turn.text.trimEnd(), turn.sources?.length ?? 0));
    const stages = $derived(
        turn.measured ? measuredStages(turn.measured)
        : turn.clock.now > 0 ? answerStages(turn.clock.sources, turn.clock.firstWord, turn.clock.now) : [],
    );
    const by = $derived(turn.measured && turn.text ? `Written by ${turn.measured.model} in ${duration(turn.measured.ms)}` : "");
    const note = $derived(
        {
            writing: !turn.sources ? "Searching" : !turn.text ? "Reading the abstracts" : "Writing",
            answered: by,
            unsourced: `${by}. It names no source, so check it in the papers before you use it.`,
            no_answer: turn.sources?.length
                ? "These abstracts do not answer the question. They may still be worth a look."
                : "No paper matches this question. Try other words.",
            search_only: "The model that writes answers is not available. These papers match your question.",
            interrupted: "The answer stopped before the end. Ask again to get all of it.",
            stopped: "You stopped this answer.",
            failed: turn.problem,
        }[turn.status],
    );
</script>

<article aria-busy={writing}>
    <h2>{turn.question}</h2>
    {#if turn.text}
        <p class="text">{#each parts as part, i (i)}{#if "cite" in part}<a
            class="cite" href="#source-{turn.id}-{part.cite}" aria-label="Source {part.cite}">{part.cite}</a>{:else}{part.text}{/if}{/each}</p>
    {/if}
    <p class={["note", { problem: turn.status === "failed" }]} role="status">{note}</p>
    <Stages {stages} />
    {#if turn.sources?.length}
        {#if turn.strategy === "bm25"}
            <p class="note">Papers found by words only, because the embedding model did not answer.</p>
        {/if}
        <ol aria-label="Papers found">
            {#each turn.sources as source (source.number)}
                <li id="source-{turn.id}-{source.number}" class={{ cited: turn.cited.includes(source.number) }}>
                    <span class="number" aria-hidden="true">{source.number}</span>
                    <div><PaperItem paper={source} /></div>
                </li>
            {/each}
        </ol>
    {/if}
</article>

<style>
    h2 {
        margin: 0 0 0.75rem;
        font-size: 1.375rem;
        font-weight: 600;
        line-height: 1.25;
        overflow-wrap: anywhere;
    }
    .text {
        margin: 0 0 1rem;
        font-size: 1.125rem;
        line-height: 1.6;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
    }
    .cite,
    .number {
        padding: 0.1em 0.45em;
        font-size: 0.8125rem;
        font-weight: 600;
        line-height: 1.4;
        color: var(--ink);
        text-decoration: none;
        background: var(--quiet);
        border-radius: 4px;
    }
    .cite {
        margin-inline: 0.15em;
        color: var(--link);
    }
    .note {
        margin: 0;
        font-size: 0.9375rem;
    }
    ol {
        margin: 1.5rem 0 0;
        padding: 0;
        list-style: none;
    }
    li {
        display: grid;
        grid-template-columns: 1.6rem 1fr;
        gap: 0.75rem;
        align-items: baseline;
        scroll-margin-block: 1rem 7rem;
    }
    li + li {
        margin-top: 1rem;
    }
    .number {
        text-align: center;
    }
    .cited .number,
    li:target .number {
        color: var(--page);
        background: var(--link);
    }
</style>
