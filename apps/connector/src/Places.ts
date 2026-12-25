import { commitFiles, committedSince } from "./CommitFiles.ts"
import { fileQuery } from "@kira/wire/Machine"
import type { LeftBehind } from "@kira/wire/Machine"
import {
	folderRefused,
	holdsSecret,
	isRefName,
	PATCH_MOST,
	SECRET_HIDDEN,
} from "@kira/wire/MachineApi"
import type {
	FilePatch,
	MachineFork,
	MachineStart,
	ScriptEnd,
	SessionPlace,
	SessionWork,
	Stay,
	TurnTold,
	FilesTold,
	FilesWant,
	TurnWant,
} from "@kira/wire/MachineApi"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import { ChildProcess } from "effect/process"
import * as Option from "effect/Option"
import type { PlatformError } from "effect/PlatformError"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type { Machine } from "./Machine.ts"
import { paths } from "./Paths.ts"
import {
	bringBack,
	canClear,
	isAllSaved,
	moveBack,
	moveOut,
	remove,
	save,
	Saved,
	savedRef,
	stays,
} from "./Archiving.ts"
import type { Stays } from "./Archiving.ts"
import { filesOf, SAID_TOO_MUCH } from "./Differing.ts"
import { makeCheckpoints } from "./Checkpoints.ts"
import type { SinceTurn } from "./TurnNotes.ts"
import { makeEditedFiles } from "./EditedFiles.ts"
import { makeSessionFiles } from "./SessionFiles.ts"
import { makeTurnReading } from "./TurnReading.ts"
import type { RepoTurns } from "./TurnsAcross.ts"
import { copyIgnored } from "./Copying.ts"
import { fill, fillWhole, foldersIn, goTo } from "./Partial.ts"
import { keptPath } from "./SignIn.ts"
import { namesIn } from "./TrackedNames.ts"

const { basename, dirname, isAbsolute, join, relative, resolve } = paths

/**
 * Where each session works on this machine.
 *
 * A session started in a folder that is a git repository gets a worktree of
 * its own, on a branch of its own that begins where the folder's HEAD is. Two
 * sessions then never write over each other, and neither writes in the
 * person's own checkout. A folder that is no repository is worked in as it
 * is, and the session says so.
 *
 * The worktrees are kept beside this machine's sign-in, never inside the
 * repository's working tree, where each would show as an untracked folder,
 * and never inside its git directory, which is git's own. A new one is given the
 * files git ignores that a program needs (Copying.ts). What this program
 * made is found there by the session's id alone, whatever kira remembers.
 *
 * When a session ends, a worktree it left as it found it (nothing changed,
 * nothing untracked, no commit) is removed with its branch. Anything else is
 * kept where it is until the session is archived: then all of it is saved, its folder goes, and
 * restoring the session brings it back (Archiving.ts). This program never removes work it has not
 * saved, never touches the branch the person has checked out, and never pushes by
 * itself (Landing.ts).
 */

/**
 * What git answered: its exit code, and what it printed. A git that could not run answers -1,
 * and one that printed more than is read answers SAID_TOO_MUCH.
 */
export interface GitAnswer {
	readonly code: number
	readonly out: string
	/** what it printed on its error output, when the caller read it (a clone's failure says why there) */
	readonly err?: string
}
export { filesOf, SAID_TOO_MUCH }
/** The code of a git that could not run, or was not done in time: it said nothing of what it was asked. */
const UNHEARD = -1

/**
 * A session's folder is in a repository, and git would not make a worktree of it. It is not started:
 * the folder itself is its person's own checkout.
 */
class NotHoused extends Data.TaggedError("NotHoused") {}

export type Git = (
	cwd: string,
	args: ReadonlyArray<string>,
	/** set for it, beside what this program has */
	env?: Readonly<Record<string, string>>,
) => Effect.Effect<GitAnswer>

/**
 * A worktree this program made, as it keeps it:
 *
 * - `open`: its session may still be working in it.
 * - `kept`: its session ended and left work in it. It stays.
 * - `cleared`: its session ended having left nothing, and it was removed.
 * - `saved`: its session was archived: all of it is saved, and its folder is removed, or about to be.
 *
 * `said` is the place kira last took for the session, so one it has not heard is said again.
 */
const Kept = Schema.Struct({
	state: Schema.Literals(["open", "kept", "cleared", "saved"]),
	/** the repository's own working tree */
	top: Schema.String,
	path: Schema.String,
	/** where in the worktree the session's terminal starts: the folder's place in the repository */
	cwd: Schema.String,
	branch: Schema.String,
	base: Schema.String,
	said: Schema.NullOr(Schema.String),
	/** what its work changed, as kira last took it; absent in a record from before this was read */
	worked: Schema.optional(Schema.NullOr(Schema.String)),
	/** its work as it was left when its session ended has been read: it is not read again */
	settled: Schema.optional(Schema.Literal("read")),
	/** what was saved of it: of a `saved` one, and of a `kept` one while it is being put away */
	saved: Schema.optional(Saved),
	/** why it stayed when it was last put away, or did not come back whole (StayWords.ts) */
	stays: Schema.optional(Schema.String),
	/** how its project's archive script went, run since it was archived: it is run once */
	script: Schema.optional(Schema.String),
	/** its branch was deleted once it was saved, all of it being on the remote */
	dropped: Schema.optional(Schema.Literal(true)),
	/** how much is in its folder, in bytes, read once its session ended; null when it could not be */
	size: Schema.optional(Schema.NullOr(Schema.Int)),
	/** its folder has been removed since: one there now is being brought back */
	gone: Schema.optional(Schema.Literal(true)),
	/** the folders of its repository it was given, when it was not given all of it */
	folders: Schema.optional(Schema.Array(Schema.String)),
	/** the pull request it began from, when it did: only then may its work be pushed onto that one's branch */
	pull: Schema.optional(
		Schema.Struct({ number: Schema.Int, branch: Schema.String, fork: Schema.Boolean }),
	),
	/** why it did not begin where it was asked to, and what was asked for: said again with its place */
	fellBack: Schema.optional(
		Schema.Struct({ why: Schema.String, name: Schema.optional(Schema.String) }),
	),
})
type Kept = typeof Kept.Type
const readRecord = Schema.decodeUnknownOption(Schema.fromJsonString(Kept))

/** Whose place it is: one of a session's several is kept under its id and a number (SessionPlaces.ts). */
export const sessionOf = (key: string) => key.split("@")[0] ?? key

/** The branch a session works on: its own, named for it, and of one name in each of its repositories. */
export const branchOf = (key: string) => `kira/${sessionOf(key)}`

/** Only an id that is plainly a name becomes a folder's and a branch's. */
const NAMEABLE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/u
export const isNameable = (session: string) => NAMEABLE.test(session)
/** What a place is kept under: a session's id, with a number for one of several. */
const isKey = (key: string) => isNameable(key.replace(/@[1-9]$/u, ""))

/** Where this machine keeps the worktrees it makes: `worktrees`, beside the sign-in. */
export const worktreesPath = () => join(dirname(keptPath()), "worktrees")

const placeOf = (record: Kept): SessionPlace => {
	const stayed = {
		...(record.stays === undefined ? {} : { stays: record.stays }),
		...(record.script === undefined ? {} : { script: record.script }),
	}
	return record.state === "cleared"
		? { _tag: "Cleared", branch: record.branch }
		: record.state === "saved"
			? {
					_tag: "Cleared",
					branch: record.branch,
					saved: true,
					...stayed,
					...(record.dropped === true ? { dropped: true } : {}),
				}
			: {
					_tag: "Worktree",
					path: record.cwd,
					branch: record.branch,
					base: record.base,
					...(typeof record.size === "number" ? { size: record.size } : {}),
					...(record.folders === undefined ? {} : { folders: record.folders }),
					...(record.fellBack === undefined
						? {}
						: {
								fellBack: {
									why: record.fellBack.why,
									...(record.fellBack.name === undefined ? {} : { name: record.fellBack.name }),
								},
							}),
					...stayed,
				}
}

/** The most files said of one session; the rest are counted. The board takes no more. */
export const WORK_FILES_MOST = 200
/** The largest new file whose lines are counted. */
const COUNTED_MOST = 1024 * 1024

export { holdsSecret }

/** The most a pull request's number can be: the board's own limit. */
const PULL_MOST = 10_000_000

/**
 * Where a new session begins, as git is told: a commit, and what to say if it is not where the
 * person asked. A name is checked here again, whatever the board checked, and goes to git as an
 * argument of `execFile`, never as part of a shell command; `refs/...` in front keeps one from
 * being read as an option.
 */
type Beginning = {
	readonly from: string
	/** in words, for this program's own log */
	readonly note?: string
	/** as a word the page says: why it did not begin where it was asked to, and what was asked for */
	readonly fellBack?: { readonly why: string; readonly name?: string }
	/** it began at this pull request's head, which the machine fetched itself */
	readonly pull?: { readonly number: number; readonly branch: string; readonly fork: boolean }
}

type WorkFile = SessionWork["files"][number]

/** What one side of a file holds, as far as it is read: its text, or why its text is not read. */
type Held =
	| { readonly _tag: "Text"; readonly text: string }
	| { readonly _tag: "Binary" }
	| { readonly _tag: "TooLarge" }
const NOTHING: Held = { _tag: "Text", text: "" }

/** Where the files git ignored are kept while its session is archived. */
const asidePath = (session: string) => join(worktreesPath(), `${session}.saved`)
const recordPath = (session: string) => join(worktreesPath(), `${session}.json`)

/** Where a branch is checked out, as git lists its worktrees; nothing where none holds it. */
const checkedOutAt = (run: Git, top: string, branch: string): Effect.Effect<string | undefined> =>
	Effect.map(run(top, ["worktree", "list", "--porcelain"]), ({ out }) => {
		let path: string | undefined
		for (const line of out.split("\n")) {
			if (line.startsWith("worktree ")) {
				path = line.slice("worktree ".length)
			} else if (line === `branch refs/heads/${branch}`) {
				return path
			}
		}
		return undefined
	})

/** The names of a deleted session's own branches, as git holds them: its own, and the ones a restore made for it. */
const ownBranches = (run: Git, top: string, session: string) =>
	Effect.map(
		run(top, [
			"for-each-ref",
			"--format=%(refname:short)",
			`refs/heads/${branchOf(session)}`,
			`refs/heads/${branchOf(session)}-restored*`,
		]),
		({ out }) => out.split("\n").filter((name) => name !== ""),
	)

const line = (answer: GitAnswer) => answer.out.trim()

/** How many lines a new file holds, counted from its bytes; null for one that is binary or too large. */
const linesOf = (bytes: Uint8Array): number | null => {
	if (bytes.includes(0)) {
		return null
	}
	let lines = 0
	for (const byte of bytes) {
		if (byte === 10) {
			lines += 1
		}
	}
	return bytes.length > 0 && bytes.at(-1) !== 10 ? lines + 1 : lines
}

const attempt = <A, E>(work: Effect.Effect<A, E>) => Effect.option(work)

/** Writes a record beside the worktrees, whole or not at all: what is saved of one is found through it. */
export const writeWhole = (files: FileSystem.FileSystem, path: string, text: string) =>
	Effect.asVoid(
		attempt(
			Effect.gen(function* () {
				yield* files.makeDirectory(worktreesPath(), { recursive: true, mode: 0o700 })
				yield* files.writeFileString(`${path}.next`, text, { mode: 0o600 })
				yield* files.rename(`${path}.next`, path)
			}),
		),
	)

/**
 * What is read and written of the worktrees' records and files, on one machine's FileSystem: the
 * records beside the sign-in, what a file in a worktree holds now, and which version of it that is.
 */
const recordsOn = (files: FileSystem.FileSystem) => {
	/** How many lines a new file holds; null for one that is binary, too large, or cannot be read. */
	const linesIn = (path: string): Effect.Effect<number | null, PlatformError> =>
		Effect.gen(function* () {
			const entry = yield* files.lstat(path)
			if (entry.type !== "File" || Number(entry.size) > COUNTED_MOST) {
				return null
			}
			return linesOf(yield* files.readFile(path))
		})

	const read = (session: string) =>
		Effect.map(attempt(files.readFileString(recordPath(session))), (stored) =>
			Option.getOrUndefined(Option.flatMap(stored, readRecord)),
		)
	const write = (session: string, record: Kept) =>
		writeWhole(files, recordPath(session), `${JSON.stringify(record, null, "\t")}\n`)
	const forget = (session: string) =>
		Effect.asVoid(attempt(files.remove(recordPath(session), { force: true })))
	const isThere = (path: string) => Effect.map(attempt(files.stat(path)), Option.isSome)
	/** The names in the folder of the worktrees; none when there is no such folder. */
	const worktreeNames = Effect.map(attempt(files.readDirectory(worktreesPath())), (names) =>
		Option.getOrElse(names, (): Array<string> => []),
	)
	const makeWorktreesFolder = attempt(
		files.makeDirectory(worktreesPath(), { recursive: true, mode: 0o700 }),
	)

	/** What a file in the worktree holds now; nothing for one that is not there. */
	const textNow = (file: string): Effect.Effect<Held> =>
		Effect.map(
			attempt(
				Effect.gen(function* () {
					const found = yield* files.lstat(file)
					// a link is never followed out of the worktree, and a folder holds no text
					if (found.type !== "File") {
						return NOTHING
					}
					if (Number(found.size) > PATCH_MOST * 4) {
						return { _tag: "TooLarge" } as const
					}
					const bytes = yield* files.readFile(file)
					return bytes.includes(0)
						? ({ _tag: "Binary" } as const)
						: ({ _tag: "Text", text: new TextDecoder().decode(bytes) } as const)
				}),
			),
			Option.getOrElse((): Held => NOTHING),
		)

	/**
	 * A file with which version of it this is, so its person sees what changed since they looked: its
	 * size and when it was last written, never anything of what it holds. None for a file whose name
	 * says it holds a secret, or one that cannot be looked at.
	 */
	const marked = (dir: string, file: WorkFile): Effect.Effect<WorkFile> =>
		holdsSecret(file.path)
			? Effect.succeed(file)
			: file.kind === "removed"
				? Effect.succeed({ ...file, mark: "removed" })
				: Effect.map(
						attempt(files.lstat(join(dir, file.path))),
						Option.match({
							onNone: () => file,
							onSome: ({ size, mtime }) => ({
								...file,
								mark: `${size}.${Option.match(mtime, { onNone: () => 0, onSome: (at) => at.getTime() })}`,
							}),
						}),
					)

	/** What came of it, with why it stays written down, so its place says so in kira. */
	const noting = <A extends { readonly _tag: string }>(
		session: string,
		work: Effect.Effect<A | Stays | undefined>,
	) =>
		Effect.tap(work, (came) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				if (came !== undefined && "why" in came && record !== undefined) {
					yield* write(session, { ...record, stays: came.why })
				}
			}),
		)

	/** The sessions whose records say so. */
	const having = (is: (record: Kept) => boolean) =>
		Effect.gen(function* () {
			const found: Array<string> = []
			for (const name of yield* worktreeNames) {
				const session = name.slice(0, -".json".length)
				const record = name.endsWith(".json") ? yield* read(session) : undefined
				if (record !== undefined && is(record)) {
					found.push(session)
				}
			}
			return found
		})

	return {
		linesIn,
		read,
		write,
		forget,
		isThere,
		worktreeNames,
		makeWorktreesFolder,
		textNow,
		marked,
		noting,
		having,
	}
}

/** What is said where a session's files are asked for and it has none here. */
export const NO_FILES =
	"This session has no folder of its own on its machine now, so there are no files to read."

/** A file that could not be read, and why, in words. */
const failed = (why: string): FilePatch => ({ _tag: "Failed", why })

/** How much a folder takes on the disk, in bytes; null when it can't be read in half a minute. */
const sizeOf = (spawner: Machine["spawner"], path: string): Effect.Effect<number | null> =>
	Effect.scoped(
		Effect.gen(function* () {
			const child = yield* spawner.spawn(
				ChildProcess.make("du", ["-sk", path], { stdin: "ignore", stderr: "ignore" }),
			)
			const [out, code] = yield* Effect.all(
				[Stream.mkString(Stream.decodeText(child.stdout)), child.exitCode],
				{ concurrency: "unbounded" },
			)
			const kilobytes = Number.parseInt(out, 10)
			return Number(code) === 0 && kilobytes >= 0 ? kilobytes * 1024 : null
		}),
	).pipe(
		Effect.timeoutOrElse({ duration: "30 seconds", orElse: () => Effect.succeed(null) }),
		Effect.orElseSucceed(() => null),
	)

export const makePlaces = (machine: Machine) => {
	const {
		linesIn,
		read,
		write,
		forget,
		isThere,
		worktreeNames,
		makeWorktreesFolder,
		textNow,
		marked,
		noting,
		having,
	} = recordsOn(machine.files)
	const run = machine.git
	const checkpoints = makeCheckpoints(run, machine.files)
	const readFiles = makeSessionFiles(run, machine.files)
	const edited = makeEditedFiles(machine.files, (session) =>
		join(worktreesPath(), `${session}.edited`),
	)
	const readTurns = makeTurnReading(run, checkpoints)
	/** A session's worktree while it stands on this machine, whether or not its agent is over. */
	const standingAt = (session: string) =>
		Effect.gen(function* () {
			const record = isKey(session) ? yield* read(session) : undefined
			return (record?.state === "open" || record?.state === "kept") && (yield* isThere(record.path))
				? record
				: undefined
		})
	/**
	 * What a session's work changed in its worktree, read now: its files against where its
	 * branch began, committed or not, then the new ones git does not ignore. Names and line
	 * counts, never what a file holds. Nothing for a session with no worktree, or when git
	 * could not say.
	 */
	const work = (session: string): Effect.Effect<SessionWork | undefined> =>
		Effect.gen(function* () {
			const record = yield* read(session)
			if (record === undefined) {
				return undefined
			}
			if (record.state === "cleared") {
				return { files: [], more: 0 }
			}
			// what it changed stays as it was last said
			if (record.state === "saved") {
				return undefined
			}
			const numstat = yield* run(record.path, ["diff", "--numstat", "-z", "-M", record.base])
			const names = yield* run(record.path, ["diff", "--name-status", "-z", "-M", record.base])
			const fresh = yield* run(record.path, ["ls-files", "--others", "--exclude-standard", "-z"])
			if (numstat.code !== 0 || names.code !== 0 || fresh.code !== 0) {
				return undefined
			}
			const tracked = filesOf(numstat.out, names.out)
			const untracked = fresh.out.split("\0").filter((path) => path !== "")
			const files: Array<WorkFile> = tracked.slice(0, WORK_FILES_MOST)
			for (const path of untracked) {
				if (files.length >= WORK_FILES_MOST) {
					break
				}
				const counted = holdsSecret(path)
					? null
					: Option.getOrNull(yield* attempt(linesIn(join(record.path, path))))
				files.push({
					path,
					kind: "added",
					lines: counted === null ? null : { added: counted, removed: 0 },
				})
			}
			return {
				files: yield* Effect.forEach(files, (file) => marked(record.path, file), {
					concurrency: 16,
				}),
				more: tracked.length + untracked.length - files.length,
			}
		})

	/** What `git show <rev>:<path>` holds; nothing for what is not there. */
	const textAt = (dir: string, rev: string, path: string): Effect.Effect<Held> =>
		Effect.map(run(dir, ["show", `${rev}:${path}`]), (answer) =>
			answer.code === SAID_TOO_MUCH
				? { _tag: "TooLarge" }
				: answer.code !== 0
					? NOTHING
					: answer.out.includes("\0")
						? { _tag: "Binary" }
						: { _tag: "Text", text: answer.out },
		)

	/**
	 * One file a session's work changed, read now for its person: what it held where the
	 * session's branch began, and what it holds in the worktree. Only a file git says changed
	 * against that base, or a new one it does not ignore, is ever opened: a path is no way to
	 * read anything else on this machine. A file whose name says it holds a secret is not
	 * opened at all.
	 */
	const patch = (session: string, path: string): Effect.Effect<FilePatch> =>
		Effect.gen(function* () {
			if (!isKey(session)) {
				return failed("This machine has no such session.")
			}
			const record = yield* read(session)
			if (record === undefined) {
				return failed("This machine keeps no worktree for that session.")
			}
			if (
				record.state === "cleared" ||
				record.state === "saved" ||
				!(yield* isThere(record.path))
			) {
				return failed("Its worktree is no longer on this machine.")
			}
			if (
				path === "" ||
				path.includes("\0") ||
				isAbsolute(path) ||
				path.split("/").some((part) => part === ".." || part === ".git")
			) {
				return failed("That is not a file in its worktree.")
			}
			const names = yield* run(record.path, ["diff", "--name-status", "-z", "-M", record.base])
			const fresh = yield* run(record.path, ["ls-files", "--others", "--exclude-standard", "-z"])
			if (names.code !== 0 || fresh.code !== 0) {
				return failed("git could not read its worktree.")
			}
			const tracked = filesOf("", names.out).find((file) => file.path === path)
			const untracked = fresh.out.split("\0").includes(path)
			if (tracked === undefined && !untracked) {
				return failed("Its work no longer changes that file.")
			}
			const was = tracked?.from ?? path
			if (holdsSecret(path) || holdsSecret(was)) {
				return { _tag: "Hidden", why: SECRET_HIDDEN }
			}
			const before =
				tracked === undefined || tracked.kind === "added"
					? NOTHING
					: yield* textAt(record.path, record.base, was)
			const after = tracked?.kind === "removed" ? NOTHING : yield* textNow(join(record.path, path))
			if (before._tag === "Binary" || after._tag === "Binary") {
				return { _tag: "Binary" }
			}
			if (
				before._tag === "TooLarge" ||
				after._tag === "TooLarge" ||
				before.text.length + after.text.length > PATCH_MOST
			) {
				return { _tag: "TooLarge" }
			}
			return { _tag: "Shown", before: before.text, after: after.text }
		})

	/** The branch its origin calls its default, as this folder last heard; none where it has no origin or none was said. */
	const defaultBranchOf = (top: string): Effect.Effect<string | null> =>
		Effect.map(
			run(top, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]),
			(found) => {
				const said = found.code === 0 ? line(found) : ""
				return said.startsWith("origin/") ? said.slice("origin/".length) : null
			},
		)

	/** Whether a worktree is there for another session to go on in: `none` for one never made, or that held nothing. */
	const standing = (record: Kept | undefined) =>
		record === undefined || record.state === "cleared"
			? Effect.succeed("none" as const)
			: record.state === "saved" || record.saved !== undefined
				? Effect.succeed("gone" as const)
				: Effect.map(isThere(record.cwd), (there) =>
						there ? ("there" as const) : ("gone" as const),
					)

	/**
	 * The worktree made for a session before, where it still is. One that was kept was archived and is
	 * restored: it may be worked in again, so its end is not remembered.
	 */
	const housedBefore = (session: string) =>
		Effect.gen(function* () {
			const before = yield* read(session)
			if (
				before === undefined ||
				(before.state !== "open" && before.state !== "kept") ||
				!(yield* isThere(before.cwd))
			) {
				return undefined
			}
			const { settled: _, size: __, ...open } = before
			const again: Kept = { ...open, state: "open" }
			yield* before.state === "kept" ? write(session, again) : Effect.void
			return { place: placeOf(again), cwd: again.cwd }
		})

	/** Where a new session in the repository at `top` begins: `head` unless it was asked to begin elsewhere. */
	const beginAt = (
		top: string,
		head: string,
		start: MachineStart | undefined,
	): Effect.Effect<Beginning> => {
		const fallback = (
			note: string,
			fellBack: { readonly why: string; readonly name?: string },
		): Beginning => ({ from: head, note, fellBack })
		return Effect.gen(function* () {
			const at = (ref: string) =>
				Effect.map(run(top, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]), (found) =>
					found.code === 0 && line(found) !== "" ? line(found) : undefined,
				)
			const base = start?.base ?? null
			if (base !== null && base.kind === "pull") {
				if (!Number.isSafeInteger(base.number) || base.number < 1 || base.number > PULL_MOST) {
					return fallback(
						"Not started from the pull request: its number is not a pull request's.",
						{
							why: "bad_number",
						},
					)
				}
				// the host keeps every pull request's head here, a fork's too; a name of the fork's is never used
				const fetched = yield* run(top, [
					"fetch",
					"--no-tags",
					"origin",
					`refs/pull/${base.number}/head`,
				])
				const found = fetched.code === 0 ? yield* at("FETCH_HEAD") : undefined
				return found === undefined
					? fallback(
							`Not started from pull request #${base.number}: it could not be fetched from origin.`,
							{ why: "pull_unreachable", name: String(base.number) },
						)
					: {
							from: found,
							pull: { number: base.number, branch: base.branch, fork: base.fork },
						}
			}
			// with none asked and none set, the repository's own default branch: where its origin says HEAD is
			const name = base !== null ? base.name : (start?.baseBranch ?? (yield* defaultBranchOf(top)))
			if (name === null) {
				return { from: head }
			}
			if (!isRefName(name)) {
				return fallback("Not started from the branch asked for: it is not a branch name.", {
					why: "bad_name",
				})
			}
			const fetched = yield* run(top, ["fetch", "--no-tags", "origin", `refs/heads/${name}`])
			const remote = fetched.code === 0 ? yield* at("FETCH_HEAD") : undefined
			if (remote !== undefined) {
				return { from: remote }
			}
			const local = yield* at(`refs/heads/${name}`)
			return local === undefined
				? fallback(`Not started from ${name}: it is nowhere on origin or here.`, {
						why: "not_found",
						name,
					})
				: {
						from: local,
						note: `Started from ${name} as it is here: origin could not be reached for it.`,
						fellBack: { why: "origin_unreachable", name },
					}
		})
	}

	/**
	 * Makes a worktree on a new branch, with these folders of its repository in it or, for null, all
	 * of it. Answers the folders it has, or nothing when git would not make it: then none is left. A
	 * branch or a folder that is there already holds somebody's work, and is neither taken nor removed.
	 */
	const makeWorktree = (
		{ top, path, branch }: Pick<Kept, "top" | "path" | "branch">,
		from: string,
		folders: ReadonlyArray<string> | null,
	) =>
		Effect.gen(function* () {
			const held = yield* run(top, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}`])
			// git answers 1 for a branch that is not there
			if (held.code !== 1 || (yield* isThere(path))) {
				return undefined
			}
			// made just now, and nobody's yet
			const takeBack = Effect.gen(function* () {
				yield* run(top, ["worktree", "remove", "--force", "--force", path])
				yield* run(top, ["branch", "-D", branch])
				return undefined
			})
			const making = Effect.gen(function* () {
				const added = yield* run(top, [
					"worktree",
					"add",
					...(folders === null ? [] : ["--no-checkout"]),
					"-b",
					branch,
					path,
					from,
				])
				// one that was not done in time has made the branch, and may have made the folder
				if (added.code !== 0) {
					return yield* takeBack
				}
				if (folders === null || (yield* fill(run, path, folders))) {
					return { folders }
				}
				if (yield* fillWhole(run, path)) {
					return { folders: null }
				}
				return yield* takeBack
			})
			// cut off with the line to kira, it is made again over the next one: a branch left here would
			// be taken for somebody's work then
			return yield* Effect.onInterrupt(making, () => takeBack)
		})

	/** Whether this folder is in a repository, by looking: for when git can't be asked. */
	const inRepository = (folder: string): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			if (yield* isThere(join(folder, ".git"))) {
				return true
			}
			const above = dirname(folder)
			return above === folder ? false : yield* inRepository(above)
		})

	/**
	 * Deletes a put-away session's own branch when every commit on it is on the remote, which is asked
	 * now: what this machine last heard of it may be old. When the remote can't be asked, or has
	 * commits this machine doesn't know, the branch stays.
	 */
	const dropBranch = ({ top, branch, saved }: Kept) =>
		Effect.gen(function* () {
			const own = `refs/heads/${branch}`
			const tip = yield* run(top, ["rev-parse", "--verify", "-q", own])
			// the session's own, still where it was when its worktree was saved
			if (!branch.startsWith("kira/") || saved?.on !== branch || line(tip) !== saved.head) {
				return false
			}
			const asked = yield* run(top, ["ls-remote", "origin", "HEAD", own])
			const there = asked.out.match(/^[0-9a-f]{40,64}(?=\t)/gmu) ?? []
			if (asked.code !== 0 || there.length === 0) {
				return false
			}
			const left = yield* run(top, [
				"rev-list",
				"--count",
				"--ignore-missing",
				saved.head,
				"--not",
				...there,
			])
			return (
				left.code === 0 &&
				line(left) === "0" &&
				(yield* run(top, ["branch", "-D", branch])).code === 0
			)
		})

	/** Never release a save through a failed record write or a ref that changed hands. */
	const release = (session: string, next: Kept, saved: Saved) =>
		Effect.gen(function* () {
			const written = yield* read(session)
			if (
				written?.state !== next.state ||
				written.branch !== next.branch ||
				written.top !== next.top ||
				written.path !== next.path ||
				written.saved?.commit !== next.saved?.commit ||
				written.saved?.commit === saved.commit
			) {
				return false
			}
			yield* run(written.top, ["update-ref", "-d", savedRef(session, saved.commit), saved.commit])
			return true
		})

	/** Removes the folder of a worktree that is saved, and writes down that it is gone. */
	const clear = (
		session: string,
		record: Kept,
		deleteBranch: boolean,
	): Effect.Effect<SessionPlace | Stays> =>
		Effect.gen(function* () {
			if (
				record.saved === undefined ||
				!(yield* canClear(run, machine.files, session, record, record.saved))
			) {
				return stays("changed")
			}
			if (!(yield* remove(run, machine.files, record))) {
				return stays("folder_left")
			}
			const gone: Kept = { ...record, gone: true, stays: undefined }
			yield* write(session, gone)
			if (!deleteBranch || !(yield* dropBranch(record))) {
				return placeOf(gone)
			}
			const dropped: Kept = { ...gone, dropped: true }
			yield* write(session, dropped)
			return placeOf(dropped)
		})

	/**
	 * Puts a session's worktree away once its terminals are over and its session is archived: saves
	 * all that is in it, then removes its folder (Archiving.ts). Cut off at any point it goes on from
	 * there the next time, rechecking the saved contents before removing the folder. Answers nothing where there is nothing to do.
	 */
	const putting = (
		session: string,
		deleteBranch: boolean,
	): Effect.Effect<SessionPlace | Stays | undefined> =>
		Effect.gen(function* () {
			const record = yield* read(session)
			if (record === undefined) {
				return undefined
			}
			if (record.state === "saved") {
				return record.gone === true ? undefined : yield* clear(session, record, deleteBranch)
			}
			if (record.state !== "kept" || !(yield* isThere(record.path))) {
				return undefined
			}
			const done = yield* save(run, machine.files, session, record)
			if (done._tag === "Stays") {
				return done
			}
			const before = record.saved?.ignored ?? []
			const saved: Saved = {
				...done.saved,
				// some may be out already, from a time this was cut off
				ignored: [...new Set([...before, ...done.saved.ignored])],
			}
			yield* write(session, { ...record, saved })
			if ((yield* read(session))?.saved?.commit !== saved.commit) {
				return stays("unwritten")
			}
			if (record.saved !== undefined && record.saved.commit !== saved.commit) {
				yield* release(session, { ...record, saved }, record.saved)
			}
			const aside = asidePath(session)
			const whole =
				(yield* moveOut(machine.files, record, aside, saved)) &&
				(yield* isAllSaved(run, machine.files, record, saved))
			const away: Kept = { ...record, state: "saved", saved, stays: undefined }
			if (whole) {
				yield* write(session, away)
			}
			// its folder goes only once it is written down where its files are
			if (!whole || (yield* read(session))?.state !== "saved") {
				if (yield* moveBack(machine.files, record, aside, saved)) {
					yield* write(session, record)
					yield* release(session, record, saved)
				}
				return stays("changed")
			}
			return yield* clear(session, away, deleteBranch)
		})

	/**
	 * Brings back the worktree of a session that was put away, as it was. Answers its place, and
	 * whether all of it is back: what is not stays saved. Nothing for a session with none put away.
	 */
	const restoring = (
		session: string,
	): Effect.Effect<
		| { readonly _tag: "Back"; readonly place: SessionPlace; readonly whole: boolean }
		| Stays
		| undefined
	> =>
		Effect.gen(function* () {
			const record = yield* read(session)
			if (record === undefined) {
				return undefined
			}
			const { saved, gone: _, size: __, stays: ___, script: ____, dropped: _____, ...rest } = record
			if (saved === undefined) {
				// it stayed where it was, and is archived no more: its script runs again another time
				yield* write(session, { ...record, stays: undefined, script: undefined })
				return undefined
			}
			const aside = asidePath(session)
			if (record.state === "kept") {
				// archived and restored before its folder went
				const whole = yield* moveBack(machine.files, record, aside, saved)
				if (whole) {
					yield* write(session, rest)
					yield* release(session, rest, saved)
				}
				const now: Kept = whole ? rest : { ...record, stays: "not_all_back" satisfies Stay }
				if (!whole) {
					yield* write(session, now)
				}
				return { _tag: "Back", place: placeOf(now), whole } as const
			}
			if (record.state !== "saved") {
				return undefined
			}
			if (record.gone !== true) {
				const cleared = yield* clear(session, record, false)
				if (cleared._tag === "Stays") {
					return cleared
				}
				if ((yield* read(session))?.gone !== true) {
					return stays("unwritten")
				}
			}
			const back = yield* bringBack(run, machine.files, session, record, aside, saved)
			if (back._tag === "Stays") {
				return back
			}
			const open: Kept = {
				...rest,
				state: "kept",
				branch: back.branch,
				// its agent may have asked git for more of them since, or for all
				folders: saved.folders,
			}
			yield* write(session, open)
			if (!(yield* release(session, open, saved))) {
				return stays("unwritten")
			}
			return { _tag: "Back", place: placeOf(open), whole: back.whole } as const
		})

	/** Whether another session took a worktree over, and this one's record of it was left by a move that was cut off. */
	const isHandedOn = (session: string, { path }: Kept) =>
		Effect.map(
			having((other) => other.path === path && other.state !== "cleared"),
			(holding) => holding.some((other) => other !== session),
		)

	/** Whether a worktree is as it was made: nothing changed, nothing untracked, no commit. */
	const isAsMade = (record: Kept) =>
		Effect.gen(function* () {
			const status = yield* run(record.path, ["status", "--porcelain"])
			const head = yield* run(record.path, ["rev-parse", "HEAD"])
			const on = yield* run(record.path, ["symbolic-ref", "--short", "-q", "HEAD"])
			const tip = yield* run(record.top, ["rev-parse", "--verify", `refs/heads/${record.branch}`])
			return (
				status.code === 0 &&
				line(status) === "" &&
				head.code === 0 &&
				line(head) === record.base &&
				on.code === 0 &&
				line(on) === record.branch &&
				tip.code === 0 &&
				line(tip) === record.base
			)
		})

	return {
		/** Where a session's worktree was last known to be; nothing for one with none. */
		place: (session: string): Effect.Effect<SessionPlace | undefined> =>
			Effect.map(read(session), (record) => (record === undefined ? undefined : placeOf(record))),

		/** Whether a worktree holds nothing its session did: it is gone, or as it was made. */
		isUntouched: (session: string) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				return (
					record === undefined ||
					record.state === "cleared" ||
					(record.state === "open" && (!(yield* isThere(record.path)) || (yield* isAsMade(record))))
				)
			}),

		putAway: (session: string, deleteBranch = false) =>
			noting(session, putting(session, deleteBranch)),
		/**
		 * Where an archived session's script is to run before its worktree is put away, and where its
		 * output is kept. Nothing for one that has no worktree left, or whose script ran already.
		 */
		scripting: (session: string) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				return record === undefined ||
					record.state !== "kept" ||
					record.saved !== undefined ||
					record.script !== undefined ||
					!(yield* isThere(record.cwd))
					? undefined
					: {
							cwd: record.cwd,
							output: join(worktreesPath(), `${session}.archive.log`),
							env: {
								KIRA_SESSION: session,
								KIRA_WORKTREE: record.path,
								KIRA_ROOT: record.top,
								KIRA_BRANCH: record.branch,
								KIRA_BASE: record.base,
								KIRA_PORT: "39400",
							},
						}
			}),
		/** Writes down how a session's archive script went. */
		scripted: (session: string, script: ScriptEnd) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				if (record !== undefined) {
					yield* write(session, { ...record, script })
				}
			}),
		restore: (session: string) => noting(session, restoring(session)),
		/**
		 * Reads how much the worktree of one ended session takes, where that was not read yet: one at
		 * a look, since a folder with much in it takes a while.
		 */
		measure: Effect.gen(function* () {
			const [session] = yield* having(({ state, size }) => state === "kept" && size === undefined)
			const record = session === undefined ? undefined : yield* read(session)
			if (session !== undefined && record !== undefined) {
				yield* write(session, { ...record, size: yield* sizeOf(machine.spawner, record.path) })
			}
		}),

		/** The sessions that are put away, or were about to be. */
		away: having(({ saved, script }) => saved !== undefined || script !== undefined),

		/**
		 * The place for a session about to start in `folder`, and the folder its terminal
		 * starts in. A worktree made for it before (the start is being tried again) is used
		 * again. It is left in the folder only where there is nothing to make a worktree of.
		 */
		house: (
			session: string,
			folder: string,
			start?: MachineStart,
			/** where its worktree goes; left out for a folder of its own beside the others */
			at?: string,
		): Effect.Effect<
			{
				readonly place: SessionPlace
				readonly cwd: string
				/** said when it did not begin where it was asked to */
				readonly note?: string
			},
			NotHoused
		> =>
			Effect.gen(function* () {
				const inFolder = { place: { _tag: "Folder", path: folder } as const, cwd: folder }
				if (!isKey(session)) {
					return inFolder
				}
				const before = yield* housedBefore(session)
				if (before !== undefined) {
					return before
				}
				const top = yield* run(folder, ["rev-parse", "--show-toplevel"])
				const base = yield* run(folder, ["rev-parse", "--verify", "HEAD^{commit}"])
				const prefix = yield* run(folder, ["rev-parse", "--show-prefix"])
				if (
					[top, base, prefix].some(({ code }) => code === UNHEARD) &&
					(yield* inRepository(folder))
				) {
					return yield* new NotHoused()
				}
				// no repository, or one with no commit yet: there is nothing to branch from
				if (top.code !== 0 || base.code !== 0 || prefix.code !== 0 || line(top) === "") {
					return inFolder
				}
				const beginning = yield* beginAt(line(top), line(base), start)
				const path = at ?? join(worktreesPath(), `${basename(line(top))}-${session}`)
				const branch = branchOf(session)
				yield* makeWorktreesFolder
				// checked here again, whatever the board checked: each goes to git as an argument
				const asked = (start?.folders ?? []).filter((folder) => folderRefused(folder) === null)
				// the one its agent starts in is among them
				const within = line(prefix).replace(/\/$/u, "")
				const made = yield* makeWorktree(
					{ top: line(top), path, branch },
					beginning.from,
					asked.length === 0 ? null : within === "" ? asked : [...new Set([...asked, within])],
				)
				if (made === undefined) {
					return yield* new NotHoused()
				}
				const fellBack =
					beginning.fellBack ??
					(asked.length > 0 && made.folders === null ? { why: "folders_unset" } : undefined)
				const record: Kept = {
					state: "open",
					top: line(top),
					path,
					cwd: resolve(path, line(prefix)),
					branch,
					base: beginning.from,
					said: null,
					...(fellBack === undefined ? {} : { fellBack }),
					...(made.folders === null ? {} : { folders: made.folders }),
					...(beginning.pull === undefined ? {} : { pull: beginning.pull }),
				}
				yield* write(session, record)
				return {
					place: placeOf(record),
					cwd: record.cwd,
					...(beginning.note === undefined ? {} : { note: beginning.note }),
				}
			}),

		/**
		 * The place for a session made from a turn of another: a worktree and a branch of its own, begun
		 * at the commit that one's branch was at then, with the files as they were and what was not
		 * committed still not. That one's are left alone. Nothing where its files of then are not kept.
		 */
		fork: (
			session: string,
			{ session: from, next }: Pick<MachineFork, "session" | "next">,
			at?: string,
		) =>
			Effect.gen(function* () {
				if (!isKey(session) || !isKey(from)) {
					return undefined
				}
				const before = yield* housedBefore(session)
				if (before !== undefined) {
					return before
				}
				const first = yield* read(from)
				if (
					first === undefined ||
					(first.state !== "open" && first.state !== "kept") ||
					!(yield* isThere(first.path))
				) {
					return undefined
				}
				const stood = yield* checkpoints.stoodAt(first, from, next)
				if (stood === undefined) {
					return undefined
				}
				const path = at ?? join(worktreesPath(), `${basename(first.top)}-${session}`)
				const branch = branchOf(session)
				yield* makeWorktreesFolder
				// the ones the first has now; all of them where it has a part no one can ask for again
				const made = yield* makeWorktree(
					{ top: first.top, path, branch },
					stood.head,
					(yield* foldersIn(run, first.path)) ?? null,
				)
				if (made === undefined) {
					return undefined
				}
				const record: Kept = {
					state: "open",
					top: first.top,
					path,
					cwd: resolve(path, relative(first.path, first.cwd)),
					branch,
					// what it changed is told from where the first began: the first one's work is in it
					base: first.base,
					said: null,
					...(made.folders === null ? {} : { folders: made.folders }),
					...(first.pull === undefined ? {} : { pull: first.pull }),
				}
				const filled = yield* goTo(run, path, "HEAD", stood.tree)
				const unstaged = yield* run(path, ["reset", "-q"])
				if (!filled || unstaged.code !== 0) {
					// made just now, and nobody's yet
					yield* remove(run, machine.files, record)
					yield* run(first.top, ["branch", "-D", branch])
					return undefined
				}
				yield* write(session, record)
				return { place: placeOf(record), cwd: record.cwd }
			}),

		/** Forgets what is left written down of a worktree that another session took over; one still its own is left. */
		dropHandedOn: (session: string) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				yield* record !== undefined && (yield* isHandedOn(session, record))
					? forget(session)
					: Effect.void
			}),

		/** Whether another session can go on in this one's worktree (see `takeUp`). */
		standing: (session: string) => Effect.flatMap(read(session), standing),

		/**
		 * The place for a session that goes on from another on this machine: that one's own worktree and
		 * branch, as they are. Its agent is over. `none` where it had none, or left nothing in it; `gone`
		 * where it had one that can't be worked in any more.
		 */
		takeUp: (session: string, from: string) =>
			Effect.gen(function* () {
				if (!isKey(session) || !isKey(from)) {
					return "none" as const
				}
				const first = yield* read(from)
				const before = yield* housedBefore(session)
				if (before !== undefined) {
					// taken up already, and cut off before the first one's record went: the folder has one owner
					if (first !== undefined && first.path === (yield* read(session))?.path) {
						yield* forget(from)
					}
					return before
				}
				const stands = yield* standing(first)
				if (first === undefined || stands !== "there") {
					return stands === "gone" ? stands : ("none" as const)
				}
				const record: Kept = {
					state: "open",
					top: first.top,
					path: first.path,
					cwd: first.cwd,
					branch: first.branch,
					base: first.base,
					said: null,
					...(first.folders === undefined ? {} : { folders: first.folders }),
					...(first.pull === undefined ? {} : { pull: first.pull }),
				}
				yield* write(session, record)
				// never without a record: what it holds would be found by nobody
				if ((yield* read(session))?.path !== first.path) {
					return "gone" as const
				}
				yield* checkpoints.drop(first, from)
				// its new agent has read none of the files its person changed: there is nothing to tell it of
				yield* edited.drop(from)
				yield* forget(from)
				return { place: placeOf(record), cwd: record.cwd }
			}),

		/**
		 * The worktree made for a session, as its setup script is told of it, with a way to copy in the
		 * files git ignores: the ones named, or the usual ones. Nothing for a session with no worktree.
		 */
		made: (session: string) =>
			Effect.map(read(session), (record) =>
				record === undefined || record.state !== "open"
					? undefined
					: {
							root: record.top,
							path: record.path,
							branch: record.branch,
							base: record.base,
							copy: (names: string | null) =>
								copyIgnored(run, machine.files, record.top, record.path, names),
						},
			),

		/**
		 * Where a session's branch is, to push it from: its worktree, or the repository itself once its
		 * person removed the worktree. Nothing for a session with none, whose empty one was removed, or
		 * that is archived: it is restored first.
		 */
		landing: (session: string, review = false) =>
			Effect.gen(function* () {
				const record = isKey(session) ? yield* read(session) : undefined
				if (record === undefined || record.state === "cleared" || record.state === "saved") {
					return undefined
				}
				if (review) {
					if (record.saved !== undefined || !(yield* isThere(record.path))) {
						return undefined
					}
					const root = yield* run(record.top, [
						"rev-parse",
						"--path-format=absolute",
						"--git-common-dir",
					])
					const work = yield* run(record.path, [
						"rev-parse",
						"--path-format=absolute",
						"--git-common-dir",
						"--show-toplevel",
						"--absolute-git-dir",
					])
					const [common, path, dir] = line(work).split("\n")
					if (
						root.code !== 0 ||
						work.code !== 0 ||
						line(root) !== common ||
						path !== record.path ||
						dir === undefined ||
						dirname(dir) !== join(line(root), "worktrees")
					) {
						return undefined
					}
					const link = yield* attempt(machine.files.readFileString(join(dir, "gitdir")))
					if (Option.isNone(link) || link.value.trim() !== join(path, ".git")) {
						return undefined
					}
					const regular = (name: string) =>
						Effect.gen(function* () {
							const file = join(path, name)
							const found = yield* machine.files.lstat(file)
							return found.type === "File" && (yield* machine.files.realPath(file)) === file
						}).pipe(Effect.orElseSucceed(() => false))
					const commit =
						record.script === undefined
							? commitFiles(machine, { path, branch: record.branch, common, dir, session })
							: undefined
					return {
						path,
						branch: record.branch,
						base: record.base,
						pull: record.pull,
						regular,
						commit,
					}
				}
				const path = (yield* isThere(record.path)) ? record.path : record.top
				return { path, branch: record.branch, base: record.base, pull: record.pull }
			}),

		/** The sessions whose worktrees may still be worked in. */
		open: having(({ state }) => state === "open"),

		/**
		 * A session's terminal is over: its worktree is removed with its branch if it was left
		 * as it was found, and kept otherwise, or where `keep` says so: another of its session's holds
		 * work. Answers nothing for a session with no worktree.
		 */
		settle: (session: string, keep = false): Effect.Effect<SessionPlace | undefined> =>
			Effect.gen(function* () {
				const record = yield* read(session)
				if (record === undefined) {
					return undefined
				}
				if (record.state !== "open") {
					return placeOf(record)
				}
				const settled = (state: "kept" | "cleared") =>
					Effect.as(write(session, { ...record, state }), placeOf({ ...record, state }))
				if (!(yield* isThere(record.path))) {
					// its person removed it themselves: the branch is theirs to keep or drop
					yield* checkpoints.drop(record, session)
					return yield* settled("cleared")
				}
				if (keep || !(yield* isAsMade(record))) {
					return yield* settled("kept")
				}
				// without --force git itself refuses a worktree that holds anything changed or untracked
				const removed = yield* run(record.top, ["worktree", "remove", record.path])
				if (removed.code !== 0) {
					return yield* settled("kept")
				}
				// the branch still points where it began: dropping it drops no commit
				yield* run(record.top, ["branch", "-D", record.branch])
				yield* checkpoints.drop(record, session)
				return yield* settled("cleared")
			}),

		work,
		names: (session: string, query: string) =>
			Effect.gen(function* () {
				if (!fileQuery(query) || !isKey(session)) {
					return []
				}
				const record = yield* read(session)
				if (
					!record ||
					record.state === "cleared" ||
					record.state === "saved" ||
					!(yield* isThere(record.path))
				) {
					return []
				}
				return yield* namesIn(run, machine.files, record.path, query)
			}),
		patch,
		/**
		 * A deleted session's leftovers go from this machine: its worktree with all that is in it,
		 * committed or not, its branch, what was saved of it when it was archived, and its record.
		 * Answers what stayed, for its person to let go. Its record stays while anything did, so the
		 * next ask goes on from there; nothing is left to ask of a session it never housed.
		 */
		forget: (session: string): Effect.Effect<ReadonlyArray<LeftBehind>> =>
			Effect.gen(function* () {
				if (!isKey(session)) {
					return []
				}
				const record = yield* read(session)
				if (record === undefined) {
					return []
				}
				const left: Array<LeftBehind> = []
				// that session's work is in there, on this branch: neither goes
				const isAnothers = yield* isHandedOn(session, record)
				// its worktree, with everything in it: its person asked for the session to be deleted
				if (
					!isAnothers &&
					(yield* isThere(record.path)) &&
					!(yield* remove(run, machine.files, record))
				) {
					left.push({ _tag: "Folder", path: record.path })
				}
				// its branch cannot go while its worktree holds it: both go together at the next ask
				if (!isAnothers && left.length === 0) {
					const own = yield* ownBranches(run, record.top, session)
					// one it took over with the folder of the session it went on from is named for that one
					const taken =
						record.branch.startsWith(branchOf("")) &&
						!own.includes(record.branch) &&
						(yield* run(record.top, ["rev-parse", "--verify", "-q", `refs/heads/${record.branch}`]))
							.code === 0
							? [record.branch]
							: []
					for (const name of [...own, ...taken]) {
						if ((yield* run(record.top, ["branch", "-D", name])).code !== 0) {
							left.push({
								_tag: "Branch",
								name,
								at: (yield* checkedOutAt(run, record.top, name)) ?? record.top,
							})
						}
					}
				}
				// what was saved of it when it was archived: under names of kira's own, and beside the worktrees
				const saved = yield* run(record.top, [
					"for-each-ref",
					"--format=%(refname)",
					`refs/kira/saved/${session}`,
				])
				for (const ref of saved.out.split("\n")) {
					if (ref !== "" && (yield* run(record.top, ["update-ref", "-d", ref])).code !== 0) {
						left.push({ _tag: "Saved", name: ref })
					}
				}
				const aside = asidePath(session)
				if (yield* isThere(aside)) {
					yield* attempt(machine.files.remove(aside, { recursive: true, force: true }))
					if (yield* isThere(aside)) {
						left.push({ _tag: "Folder", path: aside })
					}
				}
				yield* attempt(
					machine.files.remove(join(worktreesPath(), `${session}.archive.log`), { force: true }),
				)
				yield* checkpoints.drop(record, session)
				yield* edited.drop(session)
				if (left.length === 0) {
					yield* forget(session)
				}
				return left
			}),

		/** Answers what its owner asks of a session's turns. Whether its agent is at work is not looked at. */
		turns: (session: string, want: TurnWant): Effect.Effect<TurnTold> =>
			Effect.gen(function* () {
				const record = yield* standingAt(session)
				return record === undefined
					? { _tag: "Not", why: "no_worktree" }
					: yield* readTurns(record, session, want)
			}),

		/** The turns of a worktree that is one of its session's several, to be answered with the others'. */
		turnsIn: (session: string): Effect.Effect<Omit<RepoTurns, "name"> | undefined> =>
			Effect.map(standingAt(session), (record): Omit<RepoTurns, "name"> | undefined =>
				record === undefined
					? undefined
					: {
							list: checkpoints.list(record, session),
							read: (want, until) => readTurns(record, session, want, until),
							treeOf: (turn) => checkpoints.treeOf(record, session, turn),
							treeNow: checkpoints.treeNow(record),
							against: (target, shown) => checkpoints.against(record, target, shown),
							keep: (tree, as) => checkpoints.keepPutBack(record, session, tree, as),
							unkeep: (number) => checkpoints.unkeep(record, session, number),
							move: (target, shown) => checkpoints.move(record, target, shown),
						},
			),

		/**
		 * Reads the files in a session's worktree for its owner, as they are now, or writes one. Whether
		 * its agent is at work is not looked at.
		 */
		files: (session: string, want: FilesWant): Effect.Effect<FilesTold> =>
			Effect.gen(function* () {
				const record = isKey(session) ? yield* read(session) : undefined
				return (record?.state === "open" || record?.state === "kept") &&
					(yield* isThere(record.path))
					? yield* readFiles(record.path, want, (name) => edited.note(session, name))
					: {
							_tag: "Not",
							why: NO_FILES,
						}
			}),

		/** A file of its worktree is about to be written for its person: its agent is told at its next turn. */
		edited: (session: string, name: string) => edited.note(session, name),

		/** The number of the last checkpoint kept of its files; 0 for none. */
		lastTurn: (session: string) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				return record === undefined
					? 0
					: ((yield* checkpoints.list(record, session))[0]?.number ?? 0)
			}),

		/**
		 * A turn of a session's agent begins with the message at `said`: its files are kept as they are
		 * before it, under `number`, or the next. Answers what its agent is to be told ahead of the message.
		 */
		turnBegins: (session: string, said: number, number?: number): Effect.Effect<SinceTurn> =>
			Effect.gen(function* () {
				const record = yield* read(session)
				if (record?.state !== "open") {
					return { putBack: false, edited: [], commits: [] }
				}
				const { putBack, since } = yield* checkpoints.begins(record, session, said, number)
				const commits = since === null ? [] : yield* committedSince(machine, record.path, since)
				return { putBack, edited: yield* edited.take(session), commits }
			}),

		/**
		 * The sessions whose work kira has not taken as it now is, each with its work. One that
		 * may still be worked in is read every time; one that ended is read once more, as it
		 * was left, and never again.
		 */
		unworked: (only?: (session: string) => boolean) =>
			Effect.gen(function* () {
				const names = yield* worktreeNames
				const unworked: Array<{ readonly session: string; readonly work: SessionWork }> = []
				for (const name of names) {
					if (!name.endsWith(".json")) {
						continue
					}
					const session = name.slice(0, -".json".length)
					if (only !== undefined && !only(session)) {
						continue
					}
					const record = yield* read(session)
					if (record === undefined || (record.state !== "open" && record.settled === "read")) {
						continue
					}
					const now = yield* work(session)
					if (now !== undefined && JSON.stringify(now) !== record.worked) {
						unworked.push({ session, work: now })
					} else if (now !== undefined && record.state !== "open") {
						yield* write(session, { ...record, settled: "read" })
					}
				}
				return unworked
			}),

		/** kira took what a session's work changed, or will never take it: it is not said again as it is. */
		worked: (session: string, work: SessionWork) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				if (record === undefined) {
					return
				}
				yield* write(session, {
					...record,
					worked: JSON.stringify(work),
					...(record.state === "open" ? {} : { settled: "read" as const }),
				})
			}),

		/** The places kira has not taken yet, each with its session. */
		unsaid: Effect.gen(function* () {
			const names = yield* worktreeNames
			const unsaid: Array<{ readonly session: string; readonly place: SessionPlace }> = []
			for (const name of names) {
				if (!name.endsWith(".json")) {
					continue
				}
				const session = name.slice(0, -".json".length)
				const record = yield* read(session)
				if (record !== undefined && record.said !== JSON.stringify(placeOf(record))) {
					unsaid.push({ session, place: placeOf(record) })
				}
			}
			return unsaid
		}),

		/** kira took a session's place, or will never take it: it is not said again. */
		said: (session: string, place: SessionPlace) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				if (record === undefined) {
					return
				}
				// nothing is left of a cleared one once kira knows
				yield* record.state === "cleared"
					? forget(session)
					: write(session, { ...record, said: JSON.stringify(place) })
			}),
	}
}

export type Places = ReturnType<typeof makePlaces>
