export interface Command {
    name: string;
    /** One key, or two pressed one after the other: "g s". */
    keys?: string;
    run: () => unknown;
}

/** How long the second key may take. */
const SEQUENCE_MS = 1200;

/** Commands that contain every typed word, in their own order. */
export function matching(commands: Command[], typed: string): Command[] {
    const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
    return commands.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)));
}

/** Follows the keys that are pressed. Returns the command that they complete. */
export function createKeyReader(): (key: string, commands: Command[], now: number) => Command | undefined {
    let first = { key: "", at: -Infinity };
    return (key, commands, now) => {
        const pair = now - first.at < SEQUENCE_MS ? commands.find((command) => command.keys === `${first.key} ${key}`) : undefined;
        first = { key, at: pair ? -Infinity : now };
        return pair ?? commands.find((command) => command.keys === key);
    };
}
