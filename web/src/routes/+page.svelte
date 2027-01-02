<script lang="ts">
    import { building } from "$app/env";
    import { afterNavigate, goto } from "$app/navigation";
    import { navigating, page } from "$app/state";

    import { closestSentences, type Span } from "#lib/api.ts";
    import PaperItem from "#lib/PaperItem.svelte";
    import Stages from "#lib/Stages.svelte";
    import TagField from "#lib/TagField.svelte";
    import { duration, searchStages } from "#lib/stages.ts";
    import { filtersOf, type Kind, tagsOf, withTag } from "#lib/tags.ts";

    import type { PageProps } from "./$types";

    let { data }: PageProps = $props();

    const EXAMPLES = ["long-term memory for agents", "do LLM judges prefer confident claims", "vaswani"];
    const MOST = 50;

    const params = $derived(building ? new URLSearchParams() : page.url.searchParams);
    const value = (name: string) => params.get(name) ?? "";
    const q = $derived(value("q"));
    const tags = $derived(tagsOf(params));
    const filters = $derived(filtersOf(params));
    const found = $derived(data.found);
    const searching = $derived(navigating.to?.url.pathname === "/" && navigating.to.url.search !== "");

    const message = $derived.by(() => {
        if (searching) return "Searching";
        if (!found) return "";
        const count = found.papers.length;
        return `${count === 0 ? "No papers" : count === 1 ? "1 paper" : `${count} papers`} in ${duration(found.ms)}${count > 1 && found.strategy === "newest" ? ", newest first" : ""}`;
    });
    const all = $derived.by(() => {
        const more = new URLSearchParams(String(params));
        more.set("limit", String(MOST));
        return `/?${more}`;
    });

    function setTag(text: string, kind: Kind, set?: Record<string, string>) {
        const next = withTag(params, kind, set);
        if (text) next.set("q", text);
        else next.delete("q");
        return goto(`/?${next}`, { reset: false });
    }

    // After the results, which never wait for this. Without an answer nothing is marked.
    let sentences = $state.raw(new Map<string, Span>());
    $effect(() => {
        sentences = new Map();
        if (!found) return;
        const leaving = new AbortController();
        closestSentences(fetch, q.trim(), found.papers, leaving.signal)
            .then((closest) => { if (!leaving.signal.aborted) sentences = closest; }, () => {});
        return () => leaving.abort();
    });

    let field: TagField;
    afterNavigate(({ to }) => {
        // Ready to type, but without opening the keyboard of a phone.
        if (!to?.url.search && matchMedia("(pointer: fine)").matches) field.focus();
    });
</script>

<svelte:head>
    <title>{[[q, ...tags.map(({ label }) => label)].filter(Boolean).join(", "), "Paper search"].filter(Boolean).join(" - ")}</title>
    <meta name="description" content="Search arXiv papers by words and by meaning." />
</svelte:head>

<h1><label for="q">Search papers</label></h1>
<!-- A plain GET form: it also works before the scripts have loaded. -->
<form
    data-sveltekit-reset="false"
    onformdata={({ formData }) => { for (const [name, text] of [...formData]) if (text === "") formData.delete(name); }}
>
    <TagField bind:this={field} text={q} {tags} onchange={setTag}>
        {#snippet button()}<button>Search</button>{/snippet}
    </TagField>
    <!-- The tags stay when new words are searched. -->
    {#each Object.entries(filters) as [name, value] (name)}
        <input type="hidden" {name} {value} />
    {/each}
    <label class="check"><input name="rerank" type="checkbox" value="true" checked={value("rerank") === "true"} /> Rerank (slower)</label>
</form>

<div class="result" aria-busy={searching}>
    <p role="status">{message}</p>
    {#if data.problem}
        <p class="problem" role="alert">{data.problem}</p>
    {:else if found}
        {#if found.strategy !== "newest"}
            <Stages stages={searchStages(found.stages, found.ms)} />
        {/if}
        {#if value("authorName") && found.papers.length > 0}
            <p class="note">Papers by anyone called {value("authorName")}. arXiv gives names only, so two people can share one.</p>
        {/if}
        {#if found.strategy === "bm25" && found.papers.length > 0}
            <p class="note">Found by words only. The embedding model did not answer, so papers that use other words can be missing.</p>
        {/if}
        {#if value("rerank") === "true" && !found.reranked && found.strategy !== "newest" && found.papers.length > 0}
            <p class="note">Not reranked. The reranking model did not answer in time.</p>
        {/if}
        {#if found.papers.length === 0}
            <p class="note">{q ? "Try other words" : "Try another tag"}{q && tags.length > 0 ? " or fewer tags" : ""}, or <a href="/add">add the paper you miss</a>.</p>
        {/if}
        {#if q && found.papers.some(({ passage }) => passage)}
            <!-- Keeps its place while nothing is marked, so that the results do not jump. -->
            <p class={["note", { waiting: sentences.size === 0 }]}>Marked: the sentence closest to your search. It is often, but not always, the one you need.</p>
        {/if}
        <ol>
            {#each found.papers as paper (paper.arxivId)}
                <li><PaperItem {paper} {filters} sentence={sentences.get(paper.passage?.id ?? "")} /></li>
            {/each}
        </ol>
        {#if found.papers.length === 10 && !value("limit")}
            <a href={all} data-sveltekit-reset="false">Show up to {MOST}</a>
        {/if}
    {:else}
        <ul class="examples" aria-label="Examples">
            {#each EXAMPLES as example (example)}
                <li><a href="/?{new URLSearchParams({ q: example })}">{example}</a></li>
            {/each}
        </ul>
    {/if}
</div>

<style>
    .check {
        display: block;
        width: fit-content;
        margin-top: 0.5rem;
        color: var(--soft);
    }
    .check input {
        width: 1.1rem;
        height: 1.1rem;
        margin: 0 0.35rem 0 0;
        vertical-align: -0.15em;
        accent-color: var(--link);
    }
    .result {
        margin-top: 1.5rem;
    }
    [role="status"] {
        min-height: 1.5rem;
        margin: 0;
        font-weight: 600;
    }
    ol {
        margin: 1.75rem 0;
        padding: 0;
        list-style: none;
    }
    li + li {
        margin-top: 1.25rem;
    }
    .waiting {
        visibility: hidden;
    }
    .examples {
        margin-top: 0;
    }
</style>
