<script lang="ts">
    import { tick } from "svelte";
    import { building } from "$app/env";
    import { afterNavigate, goto } from "$app/navigation";
    import { page } from "$app/state";

    import Answer from "#lib/Answer.svelte";
    import { useConversation } from "#lib/conversation.svelte.ts";
    import TagField from "#lib/TagField.svelte";
    import { filtersOf, type Kind, tagsOf, withTag } from "#lib/tags.ts";

    const EXAMPLES = [
        "Can page titles help two-hop retrieval?",
        "Do confidence intervals make LLM judges think a claim is novel?",
        "How often do agents check a colleague's false note?",
    ];

    const conversation = useConversation();
    /** The tags are in the address, as in Search. The question is not: it stays out of every log. */
    const params = $derived(building ? new URLSearchParams() : page.url.searchParams);
    let field: TagField;

    function setTag(text: string, kind: Kind, set?: Record<string, string>) {
        conversation.draft = text;
        return goto(`/ask?${withTag(params, kind, set)}`, { reset: false });
    }

    async function send(question?: string) {
        const turn = conversation.ask(filtersOf(params), question);
        if (!turn) return;
        await tick();
        document.getElementById(`turn-${turn.id}`)?.scrollIntoView();
        field.focus({ preventScroll: true });
    }

    afterNavigate(({ from, to }) => {
        if (matchMedia("(pointer: fine)").matches) field.focus({ preventScroll: true });
        // Another tag changes nothing above the field.
        if (from?.url.pathname !== to?.url.pathname) document.getElementById(`turn-${conversation.current?.id}`)?.scrollIntoView();
    });
</script>

<svelte:head>
    <title>Ask - Paper search</title>
    <meta name="description" content="Ask a question and get an answer from arXiv papers, with its sources." />
</svelte:head>

<h1><label for="q">Ask the papers</label></h1>
<p class="note">A small model answers from a few abstracts and sections that fit best. It can misread them, so check the source.</p>

{#each conversation.turns as turn (turn.id)}
    <div id="turn-{turn.id}" class="turn"><Answer {turn} /></div>
{/each}

<form onsubmit={(event) => { event.preventDefault(); void send(); }}>
    <TagField bind:this={field} bind:text={conversation.draft} tags={tagsOf(params)} multiline onchange={setTag}>
        {#snippet button()}
            {#if conversation.writing}
                <button type="button" onclick={() => conversation.current?.stop()}>Stop</button>
            {:else}
                <button>Ask</button>
            {/if}
        {/snippet}
    </TagField>
</form>

{#if conversation.turns.length === 0}
    <ul class="examples" aria-label="Examples">
        {#each EXAMPLES as example (example)}
            <li><button type="button" class="link" onclick={() => send(example)}>{example}</button></li>
        {/each}
    </ul>
{/if}

<style>
    .turn {
        padding-block: 1.5rem 2rem;
        scroll-margin-top: 0.5rem;
    }
    .turn + .turn {
        border-top: 1px solid var(--line);
    }
    form {
        position: sticky;
        bottom: 0;
        padding-block: 0.75rem;
        background: var(--page);
    }
</style>
