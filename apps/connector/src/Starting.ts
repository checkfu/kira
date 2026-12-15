// What a session's terminal is started with: the program of its tool, and the label it is known by.

/** The label a session's terminal carries: the session's id. */
export const SESSION_LABEL = "kira.session"

/**
 * The program a session's coding agent is. It runs as the person, on their own sign-in. Codex
 * is told to run without its shared server, or its commands run outside its terminal.
 */
export const COMMANDS: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
	["claude-code", ["claude"]],
	["codex", ["codex", "--no-daemon"]],
]

/**
 * What a session's coding tool is started with: its program, then the person's first words
 * after `--`, so words that begin with "-" are words to it and never one of its options.
 */
export const startArgv = (
	argv: ReadonlyArray<string>,
	prompt: string | null | undefined,
): ReadonlyArray<string> => (typeof prompt === "string" ? [...argv, "--", prompt] : argv)
