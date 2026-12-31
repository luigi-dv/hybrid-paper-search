<script lang="ts">
    import { onDestroy } from "svelte";
    import { afterNavigate } from "$app/navigation";

    import { call, postJson, Problem } from "#lib/api.ts";

    type State = "ready" | "queued" | "not_found";

    const ASK_EVERY_MS = 2000;
    const TEXT: Record<State, string> = {
        ready: "The paper is here. You can search for it now.",
        queued: "In the queue. It is checked with arXiv, then its text is indexed.",
        not_found: "arXiv does not have this paper.",
    };

    let source = $state("");
    let paper = $state.raw<{ arxivId: string; status: State } | undefined>();
    let problem = $state("");
    let field: HTMLInputElement;
    let timer: ReturnType<typeof setTimeout> | undefined;

    /** Asks until the paper is there or refused. The state shown is always the last one from the API. */
    async function follow(request: () => Promise<Response>) {
        clearTimeout(timer);
        problem = "";
        try {
            const answer = (await (await request()).json()) as { arxivId: string; status: State };
            paper = answer;
            const again = () => call(fetch, `/papers/status?${new URLSearchParams({ source: answer.arxivId })}`);
            if (answer.status === "queued") timer = setTimeout(() => follow(again), ASK_EVERY_MS);
        } catch (err) {
            problem = err instanceof Problem ? err.message : "Something went wrong. Try again.";
        }
    }

    onDestroy(() => clearTimeout(timer));
    afterNavigate(() => {
        if (matchMedia("(pointer: fine)").matches) field.focus();
    });
</script>

<svelte:head>
    <title>Add a paper - Paper search</title>
    <meta name="description" content="Add a paper from arXiv by its link." />
</svelte:head>

<h1><label for="source">Add a paper</label></h1>
<p class="note" id="hint">An arXiv link, DOI or id, such as 1706.03762</p>
<form
    onsubmit={(event) => {
        event.preventDefault();
        paper = undefined;
        void follow(() => call(fetch, "/papers", postJson({ source })));
    }}
>
    <div class="field">
        <input
            id="source" required maxlength="200" autocomplete="off" spellcheck="false" aria-describedby="hint"
            data-field bind:this={field} bind:value={source}
        />
        <button>Add</button>
    </div>
</form>
<div role="status">
    {#if problem}
        <p class="problem">{problem}</p>
    {:else if paper}
        <p>{TEXT[paper.status]}</p>
        {#if paper.status === "ready"}<a href="/?{new URLSearchParams({ q: paper.arxivId })}">Search for {paper.arxivId}</a>{/if}
    {/if}
</div>
