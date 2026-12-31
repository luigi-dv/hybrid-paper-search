<script lang="ts">
    import type { Paper } from "./api";

    let { paper }: { paper: Paper } = $props();

    const authors = $derived(
        paper.authors.length > 3 ? `${paper.authors[0]} and ${paper.authors.length - 1} others` : paper.authors.join(", "),
    );
</script>

<!-- data-paper: the j and k keys move between these. -->
<a href="https://arxiv.org/abs/{paper.arxivId}" data-paper>{paper.title}</a>
<p>{[authors, paper.publishedDate.slice(0, 4), paper.categories[0]].filter(Boolean).join(", ")}</p>

<style>
    a {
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
    p {
        margin: 0.15rem 0 0;
        font-size: 0.9375rem;
        color: var(--soft);
    }
</style>
