<script lang="ts">
    import { type Snippet, tick } from "svelte";
    import type { HTMLAttributes } from "svelte/elements";

    import { Problem } from "./api";
    import { type Kind, KINDS, type Option, optionsFor, type Tag, type Typing, typingAt, without } from "./tags";

    let { text = $bindable(), tags, multiline = false, button, onchange }: {
        /** Follows the page, and what is typed since. */
        text: string;
        tags: Tag[];
        /** For questions: the field grows, and the suggestions open above it. */
        multiline?: boolean;
        button: Snippet;
        /** A tag was chosen, or taken away when `set` is missing. `text` is what stays in the field. */
        onchange: (text: string, kind: Kind, set?: Record<string, string>) => unknown;
    } = $props();

    const ASK: Record<Kind, string> = { author: "Author", topic: "Topic", year: "Year" };

    let field = $state() as HTMLInputElement | HTMLTextAreaElement;
    let typing = $state<Typing>();
    let options = $state.raw<Option[]>([]);
    let note = $state("");
    let active = $state(0);
    let asked: AbortController | undefined;
    let looking: Promise<void> | undefined;

    /** The address has only the code of a topic. Its name comes from the API, and until then the code is shown. */
    let topicNames = $state<Record<string, string>>({});
    const topic = $derived(tags.find(({ kind }) => kind === "topic")?.label);
    $effect(() => {
        if (topic === undefined) return;
        const left = new AbortController();
        optionsFor(fetch, { kind: "topic", typed: topic }, left.signal).then((found) => {
            const name = found.find(({ key }) => key === topic)?.label;
            if (name) topicNames[topic] = name;
        }, () => {});
        return () => left.abort();
    });

    const open = $derived(typing !== undefined && options.length > 0);

    export const focus = (options?: FocusOptions) => field.focus(options);

    function close() {
        asked?.abort();
        typing = undefined;
        options = [];
        note = "";
    }

    /** Looks at what stands in front of the caret, and asks for suggestions when it is a tag. */
    function look() {
        return (looking = suggest());
    }

    async function suggest() {
        const now = typingAt(field.value, field.selectionStart ?? field.value.length);
        if (!now) return close();
        if (typing && typing.kind === now.kind && typing.typed === now.typed && typing.start === now.start) {
            typing = now;
            return;
        }
        asked?.abort();
        const { signal } = (asked = new AbortController());
        typing = now;
        try {
            const found = await optionsFor(fetch, now, signal);
            if (signal.aborted) return;
            options = found;
            active = 0;
            note = found.length > 0 ? "" : now.kind === "year" ? "Write a year, such as 2025 or 2024-2026." : `No ${now.kind} here starts with “${now.typed}”.`;
        } catch (err) {
            if (signal.aborted) return;
            options = [];
            note = err instanceof Problem ? err.message : "No suggestions right now.";
        }
    }

    /** Waits for the suggestions to what is typed now, so that a fast Enter never takes an older one. */
    async function enter() {
        await looking;
        if (options.length > 0) choose(options[active]);
        // Searching for the word "author:xyz" is not what anybody wants, and the note says why nothing happens.
        else if (!typing?.byName) {
            close();
            field.form?.requestSubmit();
        }
    }

    function choose(option: Option | undefined) {
        if (!option || !typing) return;
        const { kind } = typing;
        text = without(text, typing);
        close();
        field.focus();
        onchange(text, kind, option.set);
    }

    /** Writes "author:" for the person, so that nobody has to know it. */
    async function start(kind: Kind) {
        const before = (typing ? without(text, typing) : text).trim();
        close();
        text = `${before}${before && " "}${kind}:`;
        await tick();
        field.focus();
        field.setSelectionRange(text.length, text.length);
        await look();
    }

    function remove({ kind }: Tag) {
        close();
        field.focus();
        onchange(text.trim(), kind);
    }

    function onkeydown(event: KeyboardEvent) {
        if (event.isComposing) return;
        const last = tags.at(-1);
        if (event.key === "Backspace" && text === "" && last && !event.repeat) remove(last);
        else if (event.key === "Escape" && typing) close();
        else if (event.key === "Enter" && typing && !event.shiftKey) void enter();
        else if (event.key === "Enter" && multiline && !event.shiftKey) field.form?.requestSubmit();
        else if (event.key === "ArrowDown" && open) active = (active + 1) % options.length;
        else if (event.key === "ArrowUp" && open) active = (active - 1 + options.length) % options.length;
        else return;
        event.preventDefault();
    }

    const shared = $derived<HTMLAttributes<HTMLElement> & { id: string; maxlength: number; autocomplete: "off"; "data-field": string }>({
        id: "q", maxlength: 500, autocomplete: "off", "data-field": "",
        "aria-autocomplete": "list", "aria-controls": "suggestions", "aria-describedby": "tag-note",
        "aria-activedescendant": open ? `suggestion-${active}` : undefined,
        onkeydown, oninput: look, onclick: look, onblur: close,
        onkeyup: (event) => { if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) void look(); },
    });
</script>

<div class="tags">
    {#each tags as tag (tag.kind)}
        <button type="button" class="tag" onclick={() => remove(tag)}>
            <span class="kind">{ASK[tag.kind]}</span> {(tag.kind === "topic" && topicNames[tag.label]) || tag.label}
            <span class="cross" aria-hidden="true">×</span><span class="hidden">, remove</span>
        </button>
    {/each}
</div>
<div class="field">
    {#if multiline}
        <!-- A text area may not be a combobox. It says the same with the attributes that it can have. -->
        <textarea rows="1" {...shared} aria-haspopup="listbox" bind:this={field} bind:value={text}></textarea>
    {:else}
        <!-- Not type="search": there, Escape empties the field in some browsers without telling the page. -->
        <input
            name="q" type="text" required={tags.length === 0} enterkeyhint="search" spellcheck="false" {...shared}
            role="combobox" aria-expanded={open} bind:this={field} bind:value={text}
        />
    {/if}
    {@render button()}
    <ul id="suggestions" role="listbox" class={{ above: multiline }} aria-label={typing ? ASK[typing.kind] : "Suggestions"} hidden={!open}>
        {#each options as { key, label, detail }, i (key)}
            <!-- The keyboard works through the field, as in every combobox. The field must keep the focus. -->
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <li
                id="suggestion-{i}" role="option" aria-selected={i === active}
                onpointerdown={(event) => event.preventDefault()} onclick={() => choose(options[i])} onpointermove={() => (active = i)}
            >
                {label} <span class="note">{detail}</span>
            </li>
        {/each}
    </ul>
</div>
<p id="tag-note" class="note">{note}</p>
<p class="hidden" role="status">{open ? `${options.length} ${options.length === 1 ? "suggestion" : "suggestions"}` : note}</p>
<p class="add">
    Narrow down by
    {#each KINDS as kind (kind)}
        <button type="button" class="link" data-tag={kind} onpointerdown={(event) => event.preventDefault()} onclick={() => start(kind)}>{kind}</button>
    {/each}
</p>

<style>
    .field {
        position: relative;
    }
    .tags {
        display: flex;
        flex-wrap: wrap;
        gap: 0.5rem;
    }
    .tags:has(button) {
        margin-bottom: 0.6rem;
    }
    .tag {
        padding: 0.3rem 0.7rem;
        font: inherit;
        font-weight: 600;
        color: inherit;
        text-align: left;
        overflow-wrap: anywhere;
        background: var(--quiet);
        border: 1px solid var(--line);
        border-radius: 6px;
        cursor: pointer;
    }
    .tag:hover {
        border-color: var(--ink);
    }
    .kind,
    .cross {
        font-weight: 400;
        color: var(--soft);
    }
    ul {
        position: absolute;
        top: calc(100% + 0.35rem);
        left: 0;
        z-index: 1;
        width: min(32rem, 100%);
        margin: 0;
        padding: 0.4rem;
        list-style: none;
        background: var(--page);
        border: 1px solid var(--line);
        border-radius: 8px;
        box-shadow: 0 0.6rem 1.8rem rgb(0 0 0 / 0.18);
    }
    ul.above {
        top: auto;
        bottom: calc(100% + 0.35rem);
    }
    textarea {
        field-sizing: content;
        max-height: 9rem;
        line-height: 1.4;
        resize: none;
    }
    li {
        display: flex;
        flex-wrap: wrap;
        gap: 0 1rem;
        align-items: center;
        justify-content: space-between;
        min-height: 2.5rem;
        padding: 0.25rem 0.75rem;
        overflow-wrap: anywhere;
        border-radius: 6px;
        cursor: pointer;
    }
    li[aria-selected="true"] {
        background: var(--quiet);
        box-shadow: inset 3px 0 var(--link);
    }
    li .note {
        font-size: 0.9375rem;
    }
    #tag-note {
        margin: 0.5rem 0 0;
    }
    #tag-note:empty {
        display: none;
    }
    .add {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 0 1rem;
        margin: 0.6rem 0 0;
        color: var(--soft);
    }
    .hidden {
        position: absolute;
        width: 1px;
        height: 1px;
        margin: 0;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
    }
</style>
