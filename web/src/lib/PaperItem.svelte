<script lang="ts">
    import { page } from "$app/state";

    import type { Paper, Span } from "./api";
    import MathText from "./MathText.svelte";
    import PassageText from "./PassageText.svelte";
    import { isAsked, isName, type Kind, shortList, withTag } from "./tags";

    let { paper, filters, sentence }: {
        paper: Paper;
        /** The part of its passage that is closest to the search. */
        sentence?: Span | undefined;
        /** The tags that this paper was found with. */
        filters: Record<string, string>;
    } = $props();

    let all = $state(false);
    const short = $derived(shortList(paper.authors, filters));
    const authors = $derived(all ? paper.authors : short);
    const others = $derived(paper.authors.length - short.length);
    // The first category is the main one.
    const categories = $derived(paper.categories.filter((id, i) => i === 0 || id === filters.category));

    /** The same page with this tag. Papers are shown only in the browser, so there is an address. */
    const href = (kind: Kind, set: Record<string, string>) => `${page.url.pathname}?${withTag(page.url.searchParams, kind, set)}`;
</script>

<!-- data-paper: the j and k keys move between these. -->
<a href="https://arxiv.org/abs/{paper.arxivId}" data-paper><MathText text={paper.title} /></a>
<!-- A tag changes the results or, in Ask, the next question. Only a click may do that: preloading would search on every hover. -->
{#snippet tag(kind: Kind, label: string, set: Record<string, string>, asked: boolean)}
    {#if asked}<strong>{label}</strong>{:else}<a
        href={href(kind, set)} data-sveltekit-preload-data="false" data-sveltekit-reset={page.url.pathname === "/" ? undefined : "false"}>{label}</a>{/if}
{/snippet}
<p>
    {#each authors as name, i (i)}{i > 0 ? ", " : ""}{#if isName(name)}{@render tag("author", name, { authorName: name }, isAsked(name, filters))}{:else}{name}{/if}{/each}{#if others > 0}{" "}<button type="button" aria-expanded={all} onclick={() => (all = !all)}>{all ? "(show fewer)" : `and ${others} ${others === 1 ? "other" : "others"}`}</button>{/if},
    {paper.publishedDate.slice(0, 4)}{#each categories as id (id)}, {@render tag("topic", id, { category: id }, id === filters.category)}{/each}
</p>
{#if paper.passage}
    <div><PassageText passage={paper.passage} {sentence} /></div>
{/if}

<style>
    a[data-paper] {
        font-size: 1.125rem;
        font-weight: 550;
        line-height: 1.35;
        text-decoration-thickness: 1px;
        text-underline-offset: 0.2em;
        overflow-wrap: anywhere;
    }
    a:not(:hover, :focus-visible) {
        text-decoration-color: transparent;
    }
    div {
        margin-top: 0.4rem;
    }
    p :is(a, button) {
        padding: 0;
        font: inherit;
        color: inherit;
        text-decoration: underline 1px var(--line);
        text-underline-offset: 0.2em;
        background: none;
        border: 0;
        cursor: pointer;
    }
    p :is(a, button):is(:hover, :focus-visible) {
        color: var(--link);
        text-decoration-color: currentcolor;
    }
    strong {
        font-weight: 600;
        color: var(--ink);
    }
    p {
        margin: 0.15rem 0 0;
        font-size: 0.9375rem;
        color: var(--soft);
    }
</style>
