<script lang="ts">
    import { building } from "$app/env";
    import { afterNavigate } from "$app/navigation";
    import { navigating, page } from "$app/state";

    import { FILTERS } from "#lib/api.ts";
    import PaperItem from "#lib/PaperItem.svelte";
    import Stages from "#lib/Stages.svelte";
    import { duration, searchStages } from "#lib/stages.ts";

    import type { PageProps } from "./$types";

    let { data }: PageProps = $props();

    const EXAMPLES = ["long-term memory for agents", "do LLM judges prefer confident claims", "vaswani"];
    const MOST = 50;

    const params = $derived(building ? new URLSearchParams() : page.url.searchParams);
    const value = (name: string) => params.get(name) ?? "";
    const q = $derived(value("q"));
    const filters = $derived(FILTERS.filter((name) => value(name)));
    const found = $derived(data.found);
    const searching = $derived(navigating.to?.url.pathname === "/" && navigating.to.url.search !== "");

    const message = $derived.by(() => {
        if (searching) return "Searching";
        if (!found) return "";
        const count = found.papers.length;
        return `${count === 0 ? "No papers" : count === 1 ? "1 paper" : `${count} papers`} in ${duration(found.ms)}`;
    });
    const all = $derived.by(() => {
        const more = new URLSearchParams(String(params));
        more.set("limit", String(MOST));
        return `/?${more}`;
    });

    let field: HTMLInputElement;
    afterNavigate(({ to }) => {
        // Ready to type, but without opening the keyboard of a phone.
        if (!to?.url.search && matchMedia("(pointer: fine)").matches) field.focus();
    });
</script>

<svelte:head>
    <title>{q ? `${q} - Paper search` : "Paper search"}</title>
    <meta name="description" content="Search arXiv papers by words and by meaning." />
</svelte:head>

<h1><label for="q">Search papers</label></h1>
<!-- A plain GET form: it also works before the scripts have loaded. -->
<form
    data-sveltekit-reset="false"
    onformdata={({ formData }) => { for (const [name, text] of [...formData]) if (text === "") formData.delete(name); }}
>
    <div class="field">
        <input
            id="q" name="q" type="search" required maxlength="500" autocomplete="off" enterkeyhint="search"
            data-field bind:this={field} value={q}
        />
        <button>Search</button>
    </div>
    <details open={filters.length > 0}>
        <summary>Filters{filters.length > 0 ? ` (${filters.length})` : ""}</summary>
        <div class="filters">
            <label>Author <input name="author" maxlength="100" value={value("author")} /></label>
            <label>
                Category
                <input name="category" maxlength="30" placeholder="cs.IR" pattern="[A-Za-z\-]+(\.[A-Za-z\-]+)?"
                    title="An arXiv category, such as cs.IR" value={value("category")} />
            </label>
            <label>From year <input name="yearFrom" type="number" min="1900" max="2100" value={value("yearFrom")} /></label>
            <label>To year <input name="yearTo" type="number" min="1900" max="2100" value={value("yearTo")} /></label>
            <label class="check"><input name="rerank" type="checkbox" value="true" checked={value("rerank") === "true"} /> Rerank (slower)</label>
        </div>
    </details>
</form>

<div class="result" aria-busy={searching}>
    <p role="status">{message}</p>
    {#if data.problem}
        <p class="problem" role="alert">{data.problem}</p>
    {:else if found}
        <Stages stages={searchStages(found.stages, found.ms)} />
        {#if found.strategy === "bm25" && found.papers.length > 0}
            <p class="note">Found by words only. The embedding model did not answer, so papers that use other words can be missing.</p>
        {/if}
        {#if value("rerank") === "true" && !found.reranked && found.papers.length > 0}
            <p class="note">Not reranked. The reranking model did not answer in time.</p>
        {/if}
        {#if found.papers.length === 0}
            <p class="note">Try other words{filters.length > 0 ? " or fewer filters" : ""}, or <a href="/add">add the paper you miss</a>.</p>
        {/if}
        <ol>
            {#each found.papers as paper (paper.arxivId)}
                <li><PaperItem {paper} /></li>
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
    details {
        margin-top: 0.75rem;
    }
    summary {
        width: fit-content;
        color: var(--soft);
        cursor: pointer;
    }
    .filters {
        display: grid;
        grid-template-columns: 2fr 1.2fr 1fr 1fr;
        gap: 0.75rem;
        margin-top: 0.75rem;
    }
    .filters label {
        font-size: 0.9375rem;
    }
    .filters input:not([type="checkbox"]) {
        display: block;
        width: 100%;
        margin-top: 0.2rem;
        padding: 0.45rem 0.6rem;
        font: inherit;
        color: inherit;
        background: none;
        border: 1px solid var(--soft);
        border-radius: 6px;
    }
    .filters ::placeholder {
        color: var(--soft);
    }
    .check {
        grid-column: 1 / -1;
        width: fit-content;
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
    .examples {
        margin-top: 0;
    }
    @media (max-width: 34rem) {
        .filters {
            grid-template-columns: 1fr 1fr;
        }
    }
</style>
