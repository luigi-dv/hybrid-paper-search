<script lang="ts">
    import { onMount } from "svelte";
    import { invalidate } from "$app/navigation";

    import type { PageProps } from "./$types";

    let { data }: PageProps = $props();

    const EVERY_MS = 5000;

    const rows = $derived.by(() => {
        if (!data.parts) return [];
        const { papers, database, embedding, chat, adding } = data.parts;
        return [
            {
                name: "Database", uses: "PostgreSQL with pgvector", works: database.works,
                note: database.works ? `Holds ${papers} papers and finds the nearest vectors.` : "Nothing works without it.",
            },
            {
                name: "Embedding model", uses: embedding.model?.split("@")[0], works: embedding.works,
                note: embedding.works ? "Turns text into vectors, for search by meaning." : "Search compares words only.",
            },
            {
                name: "Chat model", uses: chat.model, works: chat.works,
                note: chat.works ? "Writes the answers." : "Ask shows the papers, without a written answer.",
            },
            {
                name: "Queue for new papers", uses: "SNS and SQS", works: adding.works,
                note: adding.works ? "Takes the papers that people add." : "Papers cannot be added here.",
            },
        ];
    });

    onMount(() => {
        const timer = setInterval(() => {
            if (!document.hidden) void invalidate("app:status");
        }, EVERY_MS);
        return () => clearInterval(timer);
    });
</script>

<svelte:head>
    <title>Status - Paper search</title>
    <meta name="description" content="Which parts of the paper search work right now." />
</svelte:head>

<h1>Status</h1>
<p class="note">Asked again every {EVERY_MS / 1000} seconds while this page is open.</p>
{#if data.problem}
    <p class="problem" role="alert">{data.problem}</p>
{:else if !data.parts}
    <p role="status">Asking every part</p>
{:else}
    <dl>
        {#each rows as { name, uses, works, note } (name)}
            <div>
                <dt>{name}</dt>
                <dd class={["state", { problem: !works }]}>{works ? "Works" : "Not available"}</dd>
                <dd>{uses ? `${uses}. ` : ""}<span class="note">{note}</span></dd>
            </div>
        {/each}
    </dl>
{/if}

<style>
    dl {
        margin: 1.5rem 0 0;
    }
    dl > div {
        display: grid;
        grid-template-columns: 1fr auto;
        gap: 0.15rem 1rem;
        padding-block: 0.9rem;
        border-top: 1px solid var(--line);
    }
    dt,
    .state {
        font-weight: 600;
    }
    dd {
        margin: 0;
        overflow-wrap: anywhere;
    }
    dd:last-child {
        grid-column: 1 / -1;
    }
</style>
