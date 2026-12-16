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

/** Where a tool of its owner's own finds the person's first words: in its environment, for its command line to use. */
export const PROMPT_VARIABLE = "KIRA_PROMPT"

/** A tool of its owner's own is its command line run by the shell, in the session's worktree. */
export const otherArgv = (command: string): ReadonlyArray<string> => ["sh", "-c", command]

/** A program, and what is set for it beside what the machine sets. */
export interface Launch {
	readonly argv: ReadonlyArray<string>
	readonly env?: Record<string, string>
}

/**
 * What a session's tool is started with, given its first words: a named tool takes them as its
 * argument; the tool of its owner's own has them in its environment, which its command line may use.
 */
export const launchOf = (
	tool: string,
	argv: ReadonlyArray<string>,
	prompt: string | null | undefined,
): Launch =>
	tool === "other"
		? typeof prompt === "string"
			? { argv, env: { [PROMPT_VARIABLE]: prompt } }
			: { argv }
		: { argv: startArgv(argv, prompt) }

/**
 * What a session's coding tool is started with: its program, then the person's first words
 * after `--`, so words that begin with "-" are words to it and never one of its options.
 */
export const startArgv = (
	argv: ReadonlyArray<string>,
	prompt: string | null | undefined,
): ReadonlyArray<string> => (typeof prompt === "string" ? [...argv, "--", prompt] : argv)
