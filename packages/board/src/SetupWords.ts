import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

/**
 * How a new worktree is made ready, in the words kira and a machine share: which files git ignores
 * are copied in, and a script run before the agent starts. Both are the project's, which anyone in
 * the workspace may change, and both act on one person's computer. So a machine uses neither until
 * its owner was shown that exact text there and said yes to it: one character changed is another text.
 *
 * Schemas only, like MachineWords.ts, so the connector takes the words without taking the board.
 */

/** The most a setup script holds, in characters. */
export const SCRIPT_MOST = 8000
/** The most files a project names, and how long one name may be. */
export const COPIES_MOST = 50
const COPY_MOST = 200
/** The most of what a script wrote that leaves the machine: its end, in characters. */
export const OUTPUT_MOST = 20_000
/** How many copied files are named; the rest are counted. */
export const NAMED_MOST = 50

/** The names in the text a project holds: one on each line. */
export const copiesIn = (text: string): ReadonlyArray<string> =>
	text.split("\n").flatMap((line) => (line.trim() === "" ? [] : [line.trim()]))

/**
 * Why a name can't be one of the files to copy; null when it can. It stays inside the repository:
 * nothing that starts elsewhere (`/`, `~`, a drive) and no `..`. The machine asks this again, and
 * follows no link, which no name shows.
 */
export const copyRefused = (name: string): string | null => {
	if (name.length > COPY_MOST) {
		return `A name of a file to copy has ${COPY_MOST} characters at most.`
	}
	if (/^[/~!#-]|^[a-z]:|[\\\p{Cc}]/iu.test(name)) {
		return `${name} can't be copied: name files from the top of the repository, like .env or config/*.json.`
	}
	return name.split("/").includes("..")
		? `${name} can't be copied: files come from inside the repository only.`
		: null
}

/** A project's setup script: any text that is not only space. */
export const SetupScript = Schema.String.check(
	Schema.isMaxLength(SCRIPT_MOST),
	Schema.makeFilter((text: string) => text.trim() !== "" && !text.includes("\0")),
)

/** A project's files to copy: names or patterns as .gitignore has them, one on each line. */
export const CopyFiles = Schema.String.check(
	Schema.isMaxLength(COPIES_MOST * (COPY_MOST + 1)),
	Schema.makeFilter((text: string) => {
		const names = copiesIn(text)
		return (
			names.length > 0 &&
			names.length <= COPIES_MOST &&
			names.every((name) => copyRefused(name) === null)
		)
	}),
)

/** The most folders a project's sessions check out, and how long one's path may be. */
export const FOLDERS_MOST = 50
export const FOLDER_MOST = 200

/** The folders in the text a project holds: one on each line, without the slash one may end with. */
export const foldersOf = (text: string): ReadonlyArray<string> => [
	...new Set(copiesIn(text).map((name) => name.replace(/\/$/u, ""))),
]

/**
 * Why a folder can't be one of those checked out; null when it can. It is a plain path from the top of
 * the repository, never a pattern. The machine asks this again before it gives one to git.
 */
export const folderRefused = (folder: string): string | null => {
	if (folder.length > FOLDER_MOST) {
		return `A folder to check out has ${FOLDER_MOST} characters at most.`
	}
	return /^[~!#-]|^[a-z]:|[\\\p{Cc}*?[\]"]/iu.test(folder) ||
		folder.split("/").some((part) => part === "" || part === "." || part === "..")
		? `${folder} can't be checked out: name folders from the top of the repository, like packages/api.`
		: null
}

/** The folders of its repository a project's sessions check out: one on each line. None is all of it. */
export const CheckoutPaths = Schema.String.check(
	Schema.isMaxLength(FOLDERS_MOST * (FOLDER_MOST + 2)),
	Schema.makeFilter((text: string) => {
		const folders = foldersOf(text)
		return (
			folders.length > 0 &&
			folders.length <= FOLDERS_MOST &&
			folders.every((folder) => folderRefused(folder) === null)
		)
	}),
)

/** What makes a worktree ready, as its project had it when it was read: what the yes is for, whole. */
export const SetupPlan = Schema.Struct({
	script: Schema.NullOr(Schema.String),
	copy: Schema.NullOr(Schema.String),
})
export type SetupPlan = typeof SetupPlan.Type

export const isSamePlan = (one: SetupPlan, other: SetupPlan): boolean =>
	one.script === other.script && one.copy === other.copy

/**
 * Letters that don't show, that turn the order of the ones that do, or that only look like a space: a
 * script can hide behind them.
 */
const UNSEEN =
	/[^\P{C}\n\t]|[\u00A0\u115F\u1160\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000\u3164\uFFA0]/gu

/** A text with every letter that doesn't show said by its number, so what is read is what runs. */
export const plainly = (text: string): string =>
	text.replaceAll(
		UNSEEN,
		(letter) => `[U+${(letter.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}]`,
	)

/** A name someone else wrote, on one line and with nothing in it that a terminal would act on. */
export const oneLine = (text: string): string => plainly(text).replaceAll(/\s+/gu, " ").trim()

/** The files copied into a worktree: the first names, and how many there are. Never what they hold. */
export const Copied = Schema.Struct({
	names: Schema.Array(Schema.String.check(Schema.isMaxLength(1024))).check(
		Schema.isMaxLength(NAMED_MOST),
	),
	count: Schema.Int,
})
export type Copied = typeof Copied.Type

/** The end of what the script wrote, with what looks like a secret taken out on the machine. */
const Output = Schema.String.check(Schema.isMaxLength(OUTPUT_MOST))

/**
 * How far making it ready is, as its machine says. `run` counts the times the script was started,
 * so a press is for the run its person saw fail and not for a later one.
 */
export const SetupState = Schema.Union([
	/** The machine waits for its owner's word on the plan. */
	Schema.TaggedStruct("Asks", {}),
	Schema.TaggedStruct("Running", { run: Schema.Int, copied: Copied, output: Output }),
	/** The script ended badly, or was cut off (`code` null). The agent waits for its owner's word. */
	Schema.TaggedStruct("Failed", {
		run: Schema.Int,
		code: Schema.NullOr(Schema.Int),
		copied: Copied,
		output: Output,
	}),
	/** The agent started. `script` says whether one ran first, and how that went. */
	Schema.TaggedStruct("Ready", {
		script: Schema.Literals(["none", "refused", "unanswered", "passed", "failed"]),
		copied: Copied,
		output: Output,
	}),
])
export type SetupState = typeof SetupState.Type

/**
 * What a machine's owner said of it in kira. There is no yes here: what may run on a machine is said
 * on that machine, which keeps it there, so nothing kira says can allow it. A no holds the whole text
 * they were shown.
 */
export const SetupAnswer = Schema.Union([
	Schema.TaggedStruct("No", { plan: SetupPlan }),
	Schema.TaggedStruct("RunAgain", { run: Schema.Int }),
	Schema.TaggedStruct("StartAnyway", { run: Schema.Int }),
])
export type SetupAnswer = typeof SetupAnswer.Type

/** What a machine is told of a session that has not started: the plan, and what its owner said. */
export const SetupWanted = Schema.Struct({
	plan: SetupPlan,
	/** one this version doesn't know is none */
	answer: Schema.NullOr(SetupAnswer).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
	state: Schema.NullOr(SetupState),
})
export type SetupWanted = typeof SetupWanted.Type

/** How it stands, as a page is answered. */
export const SetupShown = Schema.Struct({
	/** null where the machine has said nothing, or something a later version knows */
	state: Schema.NullOr(SetupState).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
	/** the text that waits to be allowed: only to the machine's owner, and only while it is asked */
	asked: Schema.NullOr(SetupPlan),
	/** whether the reader is who may answer: the owner of the machine */
	yours: Schema.Boolean,
})
export type SetupShown = typeof SetupShown.Type
