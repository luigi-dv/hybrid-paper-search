<script lang="ts">
    import { piecesOf } from "./math/pieces";
    import { type Draw, loadRenderer } from "./math/renderer";

    let { text }: { text: string } = $props();

    let draw = $state.raw<Draw>();
    const pieces = $derived(piecesOf(text));
    const shown = $derived(pieces.map((piece) => ("tex" in piece ? { html: drawn(piece.tex), text: piece.source } : { html: undefined, text: piece.text })));

    $effect(() => {
        if (draw || !pieces.some((piece) => "tex" in piece)) return;
        // Without the renderer the source stays visible, so there is nothing to report.
        loadRenderer().then((loaded) => (draw = loaded), () => {});
    });

    /** Undefined when the formula cannot be drawn: then its source is shown. */
    function drawn(tex: string): string | undefined {
        try {
            return draw?.(tex);
        } catch {
            return undefined;
        }
    }
</script>

<!-- {@html} gets only what the renderer wrote, never text from a paper: the renderer escapes it. -->
{#each shown as { html, text }, i (i)}{#if html}{@html html}{:else}{text}{/if}{/each}
