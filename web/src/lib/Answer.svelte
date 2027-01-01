<script lang="ts">
    import { byPaper, pieces } from "./chat";
    import type { Turn } from "./conversation.svelte";
    import PaperItem from "./PaperItem.svelte";
    import PassageText from "./PassageText.svelte";
    import Stages from "./Stages.svelte";
    import { tagsOf } from "./tags";
    import { answerStages, duration, measuredStages } from "./stages";

    let { turn }: { turn: Turn } = $props();

    const writing = $derived(turn.status === "writing");
    const tags = $derived(tagsOf({ get: (name) => turn.filters[name] ?? null }).map(({ label }) => label));
    const parts = $derived(pieces(turn.text.trimEnd(), turn.sources?.length ?? 0));
    const stages = $derived(
        turn.measured ? measuredStages(turn.measured)
        : turn.clock.now > 0 ? answerStages(turn.clock.sources, turn.clock.firstWord, turn.clock.now) : [],
    );
    const by = $derived(turn.measured && turn.text ? `Written by ${turn.measured.model} in ${duration(turn.measured.ms)}` : "");
    const note = $derived(
        {
            writing: !turn.sources ? "Searching" : !turn.text ? "Reading the texts" : "Writing",
            answered: by,
            unsourced: `${by}. It names no source, so check it in the papers before you use it.`,
            no_answer: turn.sources?.length
                ? "These texts do not answer the question. They may still be worth a look."
                : `No paper matches this question. Try other words${tags.length > 0 ? " or fewer tags" : ""}.`,
            search_only: "The model that writes answers is not available. These papers match your question.",
            interrupted: "The answer stopped before the end. Ask again to get all of it.",
            stopped: "You stopped this answer.",
            failed: turn.problem,
        }[turn.status],
    );
</script>

<article aria-busy={writing}>
    <h2>{turn.question}</h2>
    {#if tags.length > 0}
        <p class="note tags">
            Only in papers tagged {tags.join(", ")}.{#if turn.filters.authorName}{" "}Two people can share one name, because arXiv gives names only.{/if}
        </p>
    {/if}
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
        <ul aria-label="Papers found">
            {#each byPaper(turn.sources) as [first, ...others] (first?.arxivId)}
                {#if first}
                    <li>
                        <PaperItem paper={{ ...first, passage: undefined }} filters={turn.filters} />
                        <ul aria-label="Texts of this paper">
                            {#each [first, ...others] as { number, passage, url } (number)}
                                <li id="source-{turn.id}-{number}" class={["source", { cited: turn.cited.includes(number) }]}>
                                    <span class="number"><span class="hidden">Source </span>{number}</span>
                                    <div>
                                        {#if passage}<PassageText {passage} />{:else}<a class="abstract" href={url}>Abstract</a>{/if}
                                    </div>
                                </li>
                            {/each}
                        </ul>
                    </li>
                {/if}
            {/each}
        </ul>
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
    .tags {
        margin-bottom: 0.75rem;
    }
    ul {
        margin: 1.5rem 0 0;
        padding: 0;
        list-style: none;
    }
    li ul {
        margin-top: 0.5rem;
    }
    li + li {
        margin-top: 1.5rem;
    }
    .source {
        display: grid;
        grid-template-columns: 1.6rem 1fr;
        gap: 0.75rem;
        align-items: baseline;
        scroll-margin-block: 1rem 7rem;
    }
    .source + .source {
        margin-top: 0.5rem;
    }
    /* For screen readers only. */
    .hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
    }
    .abstract {
        font-size: 0.9375rem;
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
