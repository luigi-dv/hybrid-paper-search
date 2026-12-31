<script lang="ts">
    import { duration, type Stage } from "./stages";

    /** Where the time of one request went. The bar has the proportions, the list has the numbers. */
    let { stages }: { stages: Stage[] } = $props();
</script>

{#if stages.length > 0}
    <div class="bar" aria-hidden="true">
        {#each stages as { name, ms, color } (name)}
            <span style:flex-grow={ms} style:--color={color && `var(--stage-${color})`}></span>
        {/each}
    </div>
    <ul aria-label="Where the time went">
        {#each stages as { name, ms, color } (name)}
            <li style:--color={color && `var(--stage-${color})`}>{name} <span>{duration(ms)}</span></li>
        {/each}
    </ul>
{/if}

<style>
    .bar {
        display: flex;
        gap: 2px;
        height: 6px;
        margin-block: 0.5rem;
    }
    .bar span {
        flex-basis: 2px;
        background: var(--color, var(--line));
    }
    .bar span:first-child {
        border-radius: 3px 0 0 3px;
    }
    .bar span:last-child {
        border-radius: 0 3px 3px 0;
    }
    ul {
        display: flex;
        flex-wrap: wrap;
        gap: 0.25rem 1.25rem;
        margin: 0;
        padding: 0;
        font-size: 0.875rem;
        color: var(--soft);
        list-style: none;
    }
    li::before {
        display: inline-block;
        width: 0.6rem;
        height: 0.6rem;
        margin-right: 0.4rem;
        content: "";
        background: var(--color, var(--line));
        border-radius: 2px;
    }
    li span {
        color: var(--ink);
        font-variant-numeric: tabular-nums;
    }
    @media (forced-colors: active) {
        .bar span,
        li::before {
            forced-color-adjust: none;
        }
    }
</style>
