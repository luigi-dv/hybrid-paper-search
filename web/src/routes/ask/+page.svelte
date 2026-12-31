<script lang="ts">
    import { tick } from "svelte";
    import { afterNavigate } from "$app/navigation";

    import Answer from "#lib/Answer.svelte";
    import { useConversation } from "#lib/conversation.svelte.ts";

    const EXAMPLES = [
        "Can page titles help two-hop retrieval?",
        "Do confidence intervals make LLM judges think a claim is novel?",
        "How often do agents check a colleague's false note?",
    ];

    const conversation = useConversation();
    let field: HTMLTextAreaElement;

    async function send(question?: string) {
        const turn = conversation.ask(question);
        if (!turn) return;
        await tick();
        document.getElementById(`turn-${turn.id}`)?.scrollIntoView();
        field.focus({ preventScroll: true });
    }

    function onkeydown(event: KeyboardEvent) {
        // While an input method is composing, Enter only confirms the characters.
        if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
        event.preventDefault();
        void send();
    }

    afterNavigate(() => {
        if (matchMedia("(pointer: fine)").matches) field.focus({ preventScroll: true });
        document.getElementById(`turn-${conversation.current?.id}`)?.scrollIntoView();
    });
</script>

<svelte:head>
    <title>Ask - Paper search</title>
    <meta name="description" content="Ask a question and get an answer from arXiv papers, with its sources." />
</svelte:head>

<h1><label for="question">Ask the papers</label></h1>
<p class="note">A small model answers from a few abstracts and sections that fit best. It can misread them, so check the source.</p>

{#each conversation.turns as turn (turn.id)}
    <div id="turn-{turn.id}" class="turn"><Answer {turn} /></div>
{/each}

<form onsubmit={(event) => { event.preventDefault(); void send(); }}>
    <div class="field">
        <textarea id="question" rows="1" maxlength="500" data-field bind:this={field} bind:value={conversation.draft} {onkeydown}></textarea>
        {#if conversation.writing}
            <button type="button" onclick={() => conversation.current?.stop()}>Stop</button>
        {:else}
            <button>Ask</button>
        {/if}
    </div>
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
    textarea {
        field-sizing: content;
        max-height: 9rem;
        line-height: 1.4;
        resize: none;
    }
</style>
