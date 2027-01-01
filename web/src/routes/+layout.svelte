<script lang="ts">
    import "@fontsource-variable/hanken-grotesk";
    import "../app.css";

    import { onMount } from "svelte";
    import { building } from "$app/env";
    import { goto, snapshot } from "$app/navigation";
    import { page } from "$app/state";

    import favicon from "#lib/assets/favicon.svg";
    import { type Command, createKeyReader } from "#lib/commands.ts";
    import Commands from "#lib/Commands.svelte";
    import { filtersOf, type Kind, KINDS, NAMES } from "#lib/tags.ts";
    import { Conversation, type SavedTurn, setConversation, Turn } from "#lib/conversation.svelte.ts";

    import type { LayoutProps } from "./$types";

    let { children }: LayoutProps = $props();

    const PAGES = [
        { href: "/", name: "Search", keys: "g s" },
        { href: "/ask", name: "Ask", keys: "g a" },
        { href: "/add", name: "Add", keys: "g p" },
        { href: "/status", name: "Status", keys: "g t" },
    ];

    const conversation = setConversation(new Conversation());
    // Kept in this tab only, so that coming back from a paper does not lose the answers.
    snapshot({
        id: "conversation",
        capture: () => conversation.turns.map((turn) => turn.save()),
        restore: (saved: SavedTurn[]) => {
            if (conversation.turns.length === 0) conversation.turns = saved.map((turn) => Turn.restore(turn));
        },
    });

    let menu: Commands;
    let mac = $state(false);
    /** Screen readers and voice control can trigger single keys by accident, so they can be switched off. */
    let singleKeys = $state(true);
    onMount(() => {
        mac = /Mac|iPhone|iPad/.test(navigator.userAgent);
        singleKeys = localStorage.getItem("single-keys") !== "off";
    });

    /** The search in the address. The page is built once for everyone, before there is one. */
    const query = $derived(!building && page.url.pathname === "/" ? page.url.searchParams : undefined);
    /** The tags in the address. Search and Ask have them. */
    const filters = $derived(!building && ["/", "/ask"].includes(page.url.pathname) ? filtersOf(page.url.searchParams) : {});
    const field = () => document.querySelector<HTMLElement>("[data-field]");

    function move(step: 1 | -1) {
        const papers = [...document.querySelectorAll<HTMLElement>("[data-paper]")];
        const at = papers.indexOf(document.activeElement as HTMLElement);
        const next = at === -1 ? (step === 1 ? 0 : papers.length - 1) : at + step;
        if (next < 0) field()?.focus();
        else papers[next]?.focus();
    }

    async function change(names: readonly string[], value?: string) {
        const params = new URLSearchParams(String(page.url.searchParams));
        for (const name of names) params.delete(name);
        if (value) params.set(names[0]!, value);
        await goto(`${page.url.pathname}?${params}`, { reset: false });
        // The paper that had the focus can move or be gone.
        if (query && document.activeElement === document.body) move(1);
    }

    /** The buttons under the search field do the work. */
    async function addTag(kind: Kind) {
        if (!["/", "/ask"].includes(page.url.pathname)) await goto("/");
        document.querySelector<HTMLElement>(`[data-tag=${kind}]`)?.click();
    }

    async function askNow(question: string, tags: Record<string, string> = {}) {
        if (conversation.writing) conversation.draft = question;
        else conversation.ask(tags, question);
        await goto(`/ask?${new URLSearchParams(tags)}`);
    }

    function toggleKeys() {
        singleKeys = !singleKeys;
        localStorage.setItem("single-keys", singleKeys ? "on" : "off");
    }

    const commands = $derived<Command[]>([
        { name: "Go to the text field", keys: "/", run: () => field()?.focus() },
        { name: "Next paper", keys: "j", run: () => move(1) },
        { name: "Previous paper", keys: "k", run: () => move(-1) },
        ...KINDS.map((kind) => ({ name: `Narrow down by ${kind}`, keys: `f ${kind[0]}`, run: () => addTag(kind) })),
        ...(query?.get("q")
            ? [
                { name: "Ask this as a question", keys: "a", run: () => askNow(query.get("q")!, filters) },
                query.get("rerank")
                    ? { name: "Turn reranking off", keys: "r", run: () => change(["rerank"]) }
                    : { name: "Turn reranking on", keys: "r", run: () => change(["rerank"], "true") },
                { name: "Copy a link to this search", keys: "c", run: () => navigator.clipboard.writeText(page.url.href) },
            ]
            : []),
        ...(Object.keys(filters).length > 0 ? [{ name: "Remove all tags", keys: "x", run: () => change(Object.values(NAMES).flat()) }] : []),
        ...(conversation.writing ? [{ name: "Stop writing", keys: "s", run: () => conversation.current?.stop() }] : []),
        ...(conversation.turns.length > 0 ? [{ name: "Clear all answers", run: () => conversation.clear() }] : []),
        ...PAGES.map(({ href, name, keys }) => ({ name: `Go to ${name}`, keys, run: () => goto(href) })),
        { name: "Show all commands", keys: "?", run: () => menu.open() },
        { name: `Turn single-key shortcuts ${singleKeys ? "off" : "on"}`, run: toggleKeys },
    ]);
    const forText = (typed: string): Command[] => [
        { name: `Search for “${typed}”`, run: () => goto(`/?${new URLSearchParams({ q: typed })}`) },
        { name: `Ask “${typed}”`, run: () => askNow(typed) },
    ];

    const read = createKeyReader();
    function onkeydown(event: KeyboardEvent) {
        if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
            event.preventDefault();
            return menu.open();
        }
        const target = event.target as HTMLElement;
        if (event.defaultPrevented || event.isComposing || target.closest("dialog")) return;
        if (target.closest("input, textarea, select")) {
            if (event.key === "Escape") target.blur();
            if (event.key === "ArrowDown" && target.matches("input[data-field]")) {
                event.preventDefault();
                move(1);
            }
            return;
        }
        if (!singleKeys || event.metaKey || event.ctrlKey || event.altKey) return;
        const command = read(event.key, commands, event.timeStamp);
        if (!command) return;
        event.preventDefault();
        void command.run();
    }
</script>

<svelte:head>
    <link rel="icon" href={favicon} />
</svelte:head>
<svelte:window {onkeydown} />

<a class="skip" href="#main">Skip to the content</a>
<header>
    <nav aria-label="Pages">
        {#each PAGES as { href, name } (href)}
            <a {href} aria-current={page.url.pathname === href ? "page" : undefined}>{name}</a>
        {/each}
    </nav>
    <button type="button" onclick={() => menu.open()}>Commands <kbd>{mac ? "⌘" : "Ctrl"} K</kbd></button>
</header>

<main id="main" tabindex="-1">{@render children()}</main>

<Commands bind:this={menu} commands={commands.filter(({ keys }) => keys !== "?")} {forText} />

<style>
    header,
    main {
        width: min(46rem, 100% - 2.5rem);
        margin-inline: auto;
    }
    header {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem 1rem;
        align-items: center;
        justify-content: space-between;
        padding-block: 1rem;
    }
    nav {
        display: flex;
        flex-wrap: wrap;
        gap: 0 clamp(0.8rem, 3vw, 1.5rem);
    }
    nav a {
        padding-block: 0.4rem;
        color: var(--soft);
        text-decoration: none;
        border-bottom: 2px solid transparent;
    }
    nav a:hover {
        color: var(--ink);
    }
    nav a[aria-current] {
        color: var(--ink);
        font-weight: 600;
        border-color: currentcolor;
    }
    button {
        padding: 0.4rem 0;
        font: inherit;
        color: var(--soft);
        background: none;
        border: 0;
        cursor: pointer;
    }
    button:hover {
        color: var(--ink);
    }
    main {
        padding-block: clamp(1.5rem, 7vh, 4.5rem) 4rem;
        outline: none;
    }
    .skip:not(:focus) {
        position: absolute;
        clip-path: inset(50%);
    }
    @media (max-width: 34rem) {
        /* Phones have no keyboard to show keys for. */
        button kbd {
            display: none;
        }
    }
</style>
