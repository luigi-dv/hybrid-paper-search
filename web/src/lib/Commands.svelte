<script lang="ts">
    import { type Command, matching } from "./commands";

    /** `forText` makes commands from what is typed, such as "Search for …". */
    let { commands, forText }: { commands: Command[]; forText: (typed: string) => Command[] } = $props();

    let dialog: HTMLDialogElement;
    let typed = $state("");
    const shown = $derived([...matching(commands, typed), ...(typed.trim() ? forText(typed.trim()) : [])]);
    /** Back to the first one whenever the list changes. */
    let active = $derived.by(() => {
        void shown;
        return 0;
    });

    export function open() {
        typed = "";
        if (!dialog.open) dialog.showModal();
    }

    function choose(command: Command | undefined) {
        if (!command) return;
        // Closed first: closing gives the focus back, and the command may move it.
        dialog.close();
        command.run();
    }

    function onkeydown(event: KeyboardEvent) {
        if (event.isComposing) return;
        if (event.key === "Enter") choose(shown[active]);
        else if (event.key === "ArrowDown") active = (active + 1) % shown.length;
        else if (event.key === "ArrowUp") active = (active - 1 + shown.length) % shown.length;
        else return;
        event.preventDefault();
        document.getElementById(`command-${active}`)?.scrollIntoView({ block: "nearest" });
    }
</script>

<dialog bind:this={dialog} aria-label="Commands" closedby="any">
    <input
        type="text" role="combobox" placeholder="Type a command or a question" aria-label="Command"
        aria-expanded="true" aria-controls="commands" aria-activedescendant={shown.length > 0 ? `command-${active}` : undefined}
        autocomplete="off" spellcheck="false" bind:value={typed} {onkeydown}
    />
    <ul id="commands" role="listbox" aria-label="Commands">
        {#each shown as command, i (command.name)}
            <!-- The keyboard works through the field above, as in every combobox. -->
            <!-- svelte-ignore a11y_click_events_have_key_events -->
            <li
                id="command-{i}" role="option" aria-selected={i === active}
                onclick={() => choose(command)} onpointermove={() => (active = i)}
            >
                <span>{command.name}</span>
                {#if command.keys}
                    <span class="keys">{#each command.keys.split(" ") as key (key)}<kbd>{key}</kbd>{/each}</span>
                {/if}
            </li>
        {/each}
    </ul>
</dialog>

<style>
    dialog {
        width: min(34rem, 100% - 2rem);
        max-height: min(32rem, 100dvh - 4rem);
        margin-top: max(2rem, 12vh);
        padding: 0;
        overflow: hidden;
        color: inherit;
        background: var(--page);
        border: 1px solid var(--line);
        border-radius: 10px;
        box-shadow: 0 1rem 3rem rgb(0 0 0 / 0.22);
    }
    dialog[open] {
        display: flex;
        flex-direction: column;
    }
    dialog::backdrop {
        background: rgb(0 0 0 / 0.35);
    }
    input {
        padding: 1rem 1.25rem;
        font: inherit;
        font-size: 1.125rem;
        color: inherit;
        background: none;
        border: 0;
        border-bottom: 1px solid var(--line);
        outline: none;
    }
    ul {
        margin: 0;
        padding: 0.5rem;
        overflow-y: auto;
        list-style: none;
    }
    li {
        display: flex;
        gap: 1rem;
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
    .keys {
        display: flex;
        gap: 0.25rem;
    }
</style>
