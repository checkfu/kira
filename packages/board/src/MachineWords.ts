import * as Schema from "effect/Schema"

/**
 * The words a machine and Kira say to each other about a session: the
 * board's own, and what the wire's declaration of a machine's calls is
 * written in.
 *
 * This file is schemas only and imports nothing but the schema library, so
 * the wire (and through it the connector) takes the words without taking
 * the board.
 */

/** The coding tools a machine runs, on its person's own sign-in there. */
export const MachineTool = Schema.Literals(["claude-code", "codex"])
export type MachineTool = typeof MachineTool.Type

/**
 * How a session's coding agent stands in its terminal, as its machine says:
 * at work, waiting on its person (a question, a permission), idle at its
 * prompt, or ended with its terminal.
 */
export const SessionState = Schema.Literals(["working", "waiting", "idle", "ended"])
export type SessionState = typeof SessionState.Type

/**
 * Why a machine could not start a session: its coding tool is not there, the
 * folder it was to start in is not there, or something else. One word the
 * machine picks; nothing it printed is sent.
 */
export const StartFailed = Schema.Literals(["tool_missing", "folder_missing", "other"])
export type StartFailed = typeof StartFailed.Type

/** The terminal a session runs in, as its machine names it: "t7". */
export const TerminalAddress = Schema.String.check(Schema.isPattern(/^[a-z0-9._-]{1,64}$/u))

const PlacePath = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024))
const PlaceBranch = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._/-]{1,200}$/u))

/**
 * Where on its machine a session works, as the machine says:
 *
 * - `Folder`: in the folder itself, shared with whatever else works there. The folder is not
 *   a git repository, or a worktree could not be made of it.
 * - `Worktree`: in a worktree of its own, on a branch of its own that began at `base`. Once
 *   the session has ended this means its work is kept there.
 * - `Cleared`: it ended having changed and committed nothing, so its worktree and branch
 *   were removed.
 */
export const SessionPlace = Schema.Union([
	Schema.TaggedStruct("Folder", { path: PlacePath }),
	Schema.TaggedStruct("Worktree", {
		path: PlacePath,
		branch: PlaceBranch,
		base: Schema.String.check(Schema.isPattern(/^[0-9a-f]{7,64}$/u)),
	}),
	Schema.TaggedStruct("Cleared", { branch: PlaceBranch }),
])
export type SessionPlace = typeof SessionPlace.Type
