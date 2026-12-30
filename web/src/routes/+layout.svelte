<script lang="ts">
    import "@fontsource-variable/hanken-grotesk";
    import "@fontsource-variable/stix-two-text";

    import favicon from "#lib/assets/favicon.svg";

    import type { LayoutProps } from "./$types";

    let { children }: LayoutProps = $props();
</script>

<svelte:head>
    <link rel="icon" href={favicon} />
</svelte:head>

{@render children()}

<style>
    :global {
        :root {
            /* STIX Two is made for scientific papers. */
            --text: "STIX Two Text Variable", "Times New Roman", serif;
            --ui: "Hanken Grotesk Variable", system-ui, sans-serif;
            --paper: #ffffff;
            --ink: #16243a;
            --graphite: #55647a;
            --rule: #b9c4d3;
            --link: #1c49b8;
            --marker: #ffd93b;
            --marker-soft: #fff1ae;
            color-scheme: light;
        }
        *,
        ::before,
        ::after {
            box-sizing: border-box;
        }
        body {
            margin: 0;
            font-family: var(--text);
            color: var(--ink);
            background: var(--paper);
        }
        :focus-visible {
            outline: 3px solid var(--link);
            outline-offset: 2px;
        }
        @media (prefers-reduced-motion: no-preference) {
            html {
                scroll-behavior: smooth;
            }
        }
    }
</style>
