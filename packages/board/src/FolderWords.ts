import { Schema } from "effect"
import { Id } from "./Values.ts"

// What kira asks a person's computer to do for a bot of theirs, in a folder they gave it there, and
// what the computer answers. A folder is named by the project it was set up for: kira never learns
// its path, and the machine alone says what is inside it.

/** The most text one write holds: its person reads all of it on a card. */
export const WRITE_MOST = 60_000
/** The most text of a file one read answers with. */
export const READ_MOST = 60_000
export const COMMAND_MOST = 4000
/** The most a machine answers of one act. */
const SAID_MOST = 80_000

/** A path inside a folder, from its top. The machine refuses one that leads out of it. */
export const PathWithin = Schema.String.check(Schema.isMaxLength(1000))

/**
 * A file that something runs or obeys by itself later: a hidden one, which is where shells, editors, hooks
 * and coding tools keep what they start with, and the usual ones of a project that say what to run. To
 * write one is to run a command by another way. Capital letters do not matter, nor what a computer reads past
 * in a path.
 */
export const runsLater = (path: string): boolean =>
	/(^|\/)(\.[^/]|node_modules\/|(package(-lock)?|composer|turbo|deno)\.jsonc?$|[^/]*\.config\.[^/]+$|(pnpm-workspace|lefthook|taskfile|compose|docker-compose)\.ya?ml$|(gnu)?makefile$|[^/]*\.(mk|gradle|kts|sh|bash|zsh|fish|command|ps1|bat|cmd)$|justfile$|rakefile$|gemfile$|dockerfile$|procfile$|cmakelists\.txt$|build\.rs$|cargo\.toml$|pyproject\.toml$|setup\.(py|cfg)$|conftest\.py$|(agents|claude|gemini)\.md$|(pre|post)-[a-z-]+$|(prepare-)?commit-msg$|head$)/iu.test(
		path
			.replaceAll(/\p{Cf}/gu, "")
			.split("/")
			.filter((part) => part !== "")
			.join("/"),
	)

export const FolderAct = Schema.Union([
	/** a file's text from line `from` on, counted from 1, or the names in a folder */
	Schema.TaggedStruct("Read", {
		path: PathWithin,
		from: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	}),
	/** a whole file, new or in place of the one there */
	Schema.TaggedStruct("Write", {
		path: PathWithin,
		text: Schema.String.check(Schema.isMaxLength(WRITE_MOST)),
	}),
	Schema.TaggedStruct("Run", {
		command: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(COMMAND_MOST)),
	}),
	/** its person has the file of the write `of` put back as it was before */
	Schema.TaggedStruct("PutBack", { of: Id }),
])
export type FolderAct = typeof FolderAct.Type

/** One act, under the id a write is put back by. */
export const FolderActAsked = Schema.Struct({ id: Id, project: Id, act: FolderAct })
export type FolderActAsked = typeof FolderActAsked.Type

export const FolderActTold = Schema.Union([
	/** `said`: what it read, or what the command wrote and how it ended; empty for a write */
	Schema.TaggedStruct("Done", { said: Schema.String.check(Schema.isMaxLength(SAID_MOST)) }),
	/** nothing was done, and why, in words for the bot and its person */
	Schema.TaggedStruct("Refused", { why: Schema.String.check(Schema.isMaxLength(1000)) }),
])
export type FolderActTold = typeof FolderActTold.Type
