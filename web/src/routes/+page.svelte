<script lang="ts">
    import { tick } from "svelte";

    import TurnView from "#lib/Turn.svelte";
    import { Turn } from "#lib/turns.svelte.ts";

    const EXAMPLES = [
        "Can page titles help two-hop retrieval?",
        "Do confidence intervals make LLM judges think a claim is novel?",
        "How often do agents check a colleague's false note?",
    ];

    let turns = $state.raw<Turn[]>([]);
    let question = $state("");
    let field: HTMLTextAreaElement;

    const current = $derived(turns.at(-1));
    const writing = $derived(current?.status === "writing");

    async function send(text = question) {
        if (writing || !text.trim()) return;
        const turn = new Turn(turns.length + 1, text.trim());
        turns = [...turns, turn];
        question = "";
        void turn.run();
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
</script>

<svelte:head>
    <title>Hybrid Paper Search</title>
    <meta name="description" content="Ask a question and get an answer from arXiv abstracts, with its sources." />
</svelte:head>

<main>
    {#if turns.length === 0}
        <section>
            <h1>Ask the papers</h1>
            <p>Answers are written from the arXiv abstracts stored here, and show which papers they used.</p>
            <ul>
                {#each EXAMPLES as example (example)}
                    <li><button type="button" onclick={() => send(example)}>{example}</button></li>
                {/each}
            </ul>
        </section>
    {/if}
    {#each turns as turn (turn.id)}
        <div id="turn-{turn.id}" class="turn"><TurnView {turn} /></div>
    {/each}
</main>

<form onsubmit={(event) => { event.preventDefault(); void send(); }}>
    <div class="ask">
        <label for="question">Your question</label>
        <textarea id="question" rows="1" maxlength="500" bind:this={field} bind:value={question} {onkeydown}></textarea>
        {#if writing}
            <button type="button" onclick={() => current?.stop()}>Stop</button>
        {:else}
            <button disabled={!question.trim()}>Ask</button>
        {/if}
    </div>
    <p>Answers can misread a paper, so check the source. Each question is answered on its own, and nothing you ask is saved.</p>
</form>

<style>
    main,
    .ask,
    form p {
        width: min(62rem, 100% - 2.5rem);
        margin-inline: auto;
    }
    main {
        min-height: calc(100dvh - 8.5rem);
    }
    section {
        padding-block: clamp(3rem, 16vh, 9rem) 3rem;
    }
    h1 {
        margin: 0;
        font-size: clamp(2.75rem, 8vw, 4.75rem);
        font-weight: 500;
        line-height: 1;
        letter-spacing: -0.025em;
    }
    section p {
        max-width: 32rem;
        margin: 1.25rem 0 2.25rem;
        font-size: 1.25rem;
        line-height: 1.5;
    }
    ul {
        margin: 0;
        padding: 0;
        list-style: none;
    }
    li + li {
        margin-top: 0.75rem;
    }
    li button {
        padding: 0.3rem 0.5rem;
        margin-left: -0.5rem;
        font: 1.0625rem/1.4 var(--ui);
        color: var(--ink);
        text-align: left;
        background: linear-gradient(var(--marker-soft) 0 0) 0 / 0% 100% no-repeat;
        border: 0;
        cursor: pointer;
        text-decoration: underline var(--rule);
        text-underline-offset: 0.3em;
    }
    li button:is(:hover, :focus-visible) {
        background-size: 100% 100%;
    }
    .turn + .turn {
        border-top: 1px solid var(--rule);
    }
    .turn:last-child {
        min-height: calc(100dvh - 8.5rem);
    }
    form {
        position: sticky;
        bottom: 0;
        padding-block: 1rem;
        font-family: var(--ui);
        background: var(--paper);
        border-top: 2px solid var(--ink);
    }
    .ask {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 0.35rem 1rem;
        align-items: end;
    }
    label {
        grid-column: 1 / -1;
        font-size: 0.875rem;
        font-weight: 600;
    }
    textarea {
        field-sizing: content;
        max-height: 9rem;
        padding: 0.6rem 0.75rem;
        font: 1.125rem/1.4 var(--ui);
        color: inherit;
        background: none;
        border: 1px solid var(--graphite);
        border-radius: 3px;
        resize: none;
    }
    .ask button {
        min-width: 5.5rem;
        padding: 0.65rem 1.25rem;
        font: 600 1.0625rem/1.4 var(--ui);
        color: var(--paper);
        background: var(--ink);
        border: 1px solid var(--ink);
        border-radius: 3px;
        cursor: pointer;
    }
    .ask button:disabled {
        color: var(--graphite);
        background: none;
        border-color: var(--rule);
        cursor: default;
    }
    form p {
        margin-block: 0.6rem 0;
        font-size: 0.875rem;
        color: var(--graphite);
    }
    @media (prefers-reduced-motion: no-preference) {
        li button {
            transition: background-size 0.25s ease-out;
        }
    }
</style>
