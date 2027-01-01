<script lang="ts">
    import { type Passage, placeOf } from "./api";
    import MathText from "./MathText.svelte";

    let { passage }: { passage: Passage } = $props();
</script>

<!-- The name of the section, and not the text, is the link: short to hear in a screen reader. -->
<p><a href={passage.url}>{placeOf(passage)}</a>, {passage.license}</p>
<p class="text"><MathText text={passage.text} /></p>

<style>
    p {
        margin: 0;
        font-size: 0.9375rem;
        color: var(--soft);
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
