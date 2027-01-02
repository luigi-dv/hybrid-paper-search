<script lang="ts">
    import { type Passage, placeOf, type Span } from "./api";
    import MathText from "./MathText.svelte";

    let { passage, sentence }: {
        passage: Passage;
        /** The part to mark. The text then starts there, because only two lines are shown. */
        sentence?: Span | undefined;
    } = $props();
</script>

<!-- The name of the section, and not the text, is the link: short to hear in a screen reader. -->
<p><a href={passage.url}>{placeOf(passage)}</a>, {passage.license}</p>
<p class="text">
    {#if sentence}
        {sentence.start > 0 ? "… " : ""}<mark><MathText text={passage.text.slice(sentence.start, sentence.end)} /></mark><MathText text={passage.text.slice(sentence.end)} />
    {:else}
        <MathText text={passage.text} />
    {/if}
</p>

<style>
    p {
        margin: 0;
        font-size: 0.9375rem;
        color: var(--soft);
    }
    mark {
        color: var(--ink);
        background: var(--mark);
        border-radius: 2px;
        box-decoration-break: clone;
        -webkit-box-decoration-break: clone;
    }
    .text {
        display: -webkit-box;
        overflow: hidden;
        margin-top: 0.15rem;
        overflow-wrap: anywhere;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
    }
</style>
