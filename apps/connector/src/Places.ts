import { holdsSecret, PATCH_MOST, SECRET_HIDDEN } from "@kira/wire/MachineApi"
import type { FilePatch, SessionPlace, SessionWork } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { execFile } from "node:child_process"
import { lstat, mkdir, open, readFile, readdir, rm, stat, writeFile } from "node:fs/promises"
import { basename, dirname, isAbsolute, join, resolve } from "node:path"
import { copyIgnored } from "./Copying.ts"
import { keptPath } from "./SignIn.ts"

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
 * made is found there by the session's id alone, whatever Kira remembers.
 *
 * When a session ends, a worktree it left as it found it (nothing changed,
 * nothing untracked, no commit) is removed with its branch. Anything else is
 * kept where it is: this program never removes work, never touches the
 * branch the person has checked out, and never pushes.
 */

/**
 * What git answered: its exit code, and what it printed. A git that could not run answers -1,
 * and one that printed more than is read answers SAID_TOO_MUCH.
 */
export interface GitAnswer {
	readonly code: number
	readonly out: string
}
export const SAID_TOO_MUCH = -2
export type Git = (cwd: string, args: ReadonlyArray<string>) => Effect.Effect<GitAnswer>

/** git on this machine, as the person: never asking at a prompt, and given half a minute. */
export const git: Git = (cwd, args) =>
	Effect.callback<GitAnswer>((resume) => {
		execFile(
			"git",
			["-C", cwd, ...args],
			{
				timeout: 30_000,
				maxBuffer: 4 * 1024 * 1024,
				env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
			},
			(error, stdout) => {
				const code =
					error === null
						? 0
						: typeof error.code === "number"
							? error.code
							: error.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER"
								? SAID_TOO_MUCH
								: -1
				resume(Effect.succeed({ code, out: stdout }))
			},
		)
	})

/**
 * A worktree this program made, as it keeps it:
 *
 * - `open`: its session may still be working in it.
 * - `kept`: its session ended and left work in it. It stays.
 * - `cleared`: its session ended having left nothing, and it was removed.
 *
 * `said` is the place Kira last took for the session, so one it has not heard is said again.
 */
const Record = Schema.Struct({
	state: Schema.Literals(["open", "kept", "cleared"]),
	/** the repository's own working tree */
	top: Schema.String,
	path: Schema.String,
	/** where in the worktree the session's terminal starts: the folder's place in the repository */
	cwd: Schema.String,
	branch: Schema.String,
	base: Schema.String,
	said: Schema.NullOr(Schema.String),
	/** what its work changed, as Kira last took it; absent in a record from before this was read */
	worked: Schema.optional(Schema.NullOr(Schema.String)),
	/** its work as it was left when its session ended has been read: it is not read again */
	settled: Schema.optional(Schema.Literal("read")),
})
type Record = typeof Record.Type
const readRecord = Schema.decodeUnknownOption(Schema.fromJsonString(Record))

/** The branch a session works on: its own, named for it. */
export const branchOf = (session: string) => `kira/${session}`

/** Only an id that is plainly a name becomes a folder's and a branch's. */
const NAMEABLE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/u
export const isNameable = (session: string) => NAMEABLE.test(session)

/** Where this machine keeps the worktrees it makes: `worktrees`, beside the sign-in. */
export const worktreesPath = () => join(dirname(keptPath()), "worktrees")

const placeOf = (record: Record): SessionPlace =>
	record.state === "cleared"
		? { _tag: "Cleared", branch: record.branch }
		: { _tag: "Worktree", path: record.cwd, branch: record.branch, base: record.base }

/** The most files said of one session; the rest are counted. The board takes no more. */
export const WORK_FILES_MOST = 200
/** The largest new file whose lines are counted. */
const COUNTED_MOST = 1024 * 1024

export { holdsSecret }

type WorkFile = SessionWork["files"][number]

/** What one side of a file holds, as far as it is read: its text, or why its text is not read. */
type Held =
	| { readonly _tag: "Text"; readonly text: string }
	| { readonly _tag: "Binary" }
	| { readonly _tag: "TooLarge" }
const NOTHING: Held = { _tag: "Text", text: "" }

/**
 * What `git diff --numstat -z -M <base>` and `git diff --name-status -z -M <base>` say, as
 * files: each path with its kind and its line counts. A binary file has no counts.
 */
export const filesOf = (numstat: string, nameStatus: string): ReadonlyArray<WorkFile> => {
	const lines = new Map<string, WorkFile["lines"]>()
	const counts = numstat.split("\0")
	for (let at = 0; at < counts.length; at += 1) {
		const [added, removed, path] = (counts[at] ?? "").split("\t")
		if (added === undefined || removed === undefined || path === undefined) {
			continue
		}
		// a renamed file's two names follow, each on its own
		const name = path === "" ? (counts[(at += 2)] ?? "") : path
		lines.set(
			name,
			added === "-" || removed === "-" ? null : { added: Number(added), removed: Number(removed) },
		)
	}
	const files: Array<WorkFile> = []
	const names = nameStatus.split("\0")
	for (let at = 0; at + 1 < names.length; at += 2) {
		const status = names[at] ?? ""
		const first = names[at + 1] ?? ""
		const renamed = status.startsWith("R") || status.startsWith("C")
		const path = renamed ? (names[(at += 1) + 1] ?? "") : first
		if (path === "") {
			continue
		}
		const counted = lines.get(path) ?? null
		files.push({
			path,
			kind: status.startsWith("A")
				? "added"
				: status.startsWith("D")
					? "removed"
					: status.startsWith("R")
						? "renamed"
						: status.startsWith("C")
							? "added"
							: "changed",
			...(status.startsWith("R") ? { from: first } : {}),
			lines: holdsSecret(path) ? null : counted,
		})
	}
	return files
}

/** How many lines a new file holds; null for one that is binary, too large, or cannot be read. */
const linesIn = async (path: string): Promise<number | null> => {
	const file = await open(path, "r")
	try {
		const { size } = await file.stat()
		if (size > COUNTED_MOST) {
			return null
		}
		const bytes = (await file.readFile()) as Uint8Array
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
	} finally {
		await file.close()
	}
}

const attempt = <A>(work: () => Promise<A>) =>
	Effect.option(Effect.tryPromise({ try: work, catch: () => "failed" as const }))

const recordPath = (session: string) => join(worktreesPath(), `${session}.json`)
const read = (session: string) =>
	Effect.map(
		attempt(() => readFile(recordPath(session), "utf8")),
		(stored) => Option.getOrUndefined(Option.flatMap(stored, readRecord)),
	)
const write = (session: string, record: Record) =>
	Effect.asVoid(
		attempt(async () => {
			await mkdir(worktreesPath(), { recursive: true, mode: 0o700 })
			await writeFile(recordPath(session), `${JSON.stringify(record, null, "\t")}\n`)
		}),
	)
const forget = (session: string) =>
	Effect.asVoid(attempt(() => rm(recordPath(session), { force: true })))
const isThere = (path: string) =>
	Effect.map(
		attempt(() => stat(path)),
		Option.isSome,
	)
const line = (answer: GitAnswer) => answer.out.trim()

/** What a file in the worktree holds now; nothing for one that is not there. */
const textNow = (file: string): Effect.Effect<Held> =>
	Effect.map(
		attempt(async (): Promise<Held> => {
			const found = await lstat(file)
			// a link is never followed out of the worktree, and a folder holds no text
			if (!found.isFile()) {
				return NOTHING
			}
			if (found.size > PATCH_MOST * 4) {
				return { _tag: "TooLarge" }
			}
			const bytes = (await readFile(file)) as Uint8Array
			return bytes.includes(0)
				? { _tag: "Binary" }
				: { _tag: "Text", text: new TextDecoder().decode(bytes) }
		}),
		Option.getOrElse(() => NOTHING),
	)

/** A file that could not be read, and why, in words. */
const failed = (why: string): FilePatch => ({ _tag: "Failed", why })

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
					attempt(() => lstat(join(dir, file.path))),
					Option.match({
						onNone: () => file,
						onSome: ({ size, mtimeMs }) => ({ ...file, mark: `${size}.${Math.floor(mtimeMs)}` }),
					}),
				)

export const makePlaces = (run: Git = git) => {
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
					: Option.getOrNull(yield* attempt(() => linesIn(join(record.path, path))))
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
			if (!isNameable(session)) {
				return failed("This machine has no such session.")
			}
			const record = yield* read(session)
			if (record === undefined) {
				return failed("This machine keeps no worktree for that session.")
			}
			if (record.state === "cleared" || !(yield* isThere(record.path))) {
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

	return {
		/**
		 * The place for a session about to start in `folder`, and the folder its terminal
		 * starts in. A worktree made for it before (the start is being tried again) is used
		 * again. Anything that keeps a worktree from being made leaves it in the folder.
		 */
		house: (
			session: string,
			folder: string,
		): Effect.Effect<{ readonly place: SessionPlace; readonly cwd: string }> =>
			Effect.gen(function* () {
				const inFolder = { place: { _tag: "Folder", path: folder } as const, cwd: folder }
				if (!isNameable(session)) {
					return inFolder
				}
				const before = yield* read(session)
				if (before !== undefined && before.state === "open" && (yield* isThere(before.cwd))) {
					return { place: placeOf(before), cwd: before.cwd }
				}
				const top = yield* run(folder, ["rev-parse", "--show-toplevel"])
				const base = yield* run(folder, ["rev-parse", "--verify", "HEAD^{commit}"])
				const prefix = yield* run(folder, ["rev-parse", "--show-prefix"])
				// no repository, or one with no commit yet: there is nothing to branch from
				if (top.code !== 0 || base.code !== 0 || prefix.code !== 0 || line(top) === "") {
					return inFolder
				}
				const path = join(worktreesPath(), `${basename(line(top))}-${session}`)
				const branch = branchOf(session)
				yield* attempt(() => mkdir(worktreesPath(), { recursive: true, mode: 0o700 }))
				const added = yield* run(line(top), ["worktree", "add", "-b", branch, path, line(base)])
				if (added.code !== 0) {
					return inFolder
				}
				const record: Record = {
					state: "open",
					top: line(top),
					path,
					cwd: resolve(path, line(prefix)),
					branch,
					base: line(base),
					said: null,
				}
				yield* write(session, record)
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
							copy: (names: string | null) => copyIgnored(run, record.top, record.path, names),
						},
			),

		/** The sessions whose worktrees may still be worked in. */
		open: Effect.gen(function* () {
			const names = Option.getOrElse(
				yield* attempt(() => readdir(worktreesPath())),
				(): Array<string> => [],
			)
			const open: Array<string> = []
			for (const name of names) {
				if (!name.endsWith(".json")) {
					continue
				}
				const session = name.slice(0, -".json".length)
				if ((yield* read(session))?.state === "open") {
					open.push(session)
				}
			}
			return open
		}),

		/**
		 * A session's terminal is over: its worktree is removed with its branch if it was left
		 * as it was found, and kept otherwise. Answers nothing for a session with no worktree.
		 */
		settle: (session: string): Effect.Effect<SessionPlace | undefined> =>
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
					return yield* settled("cleared")
				}
				const status = yield* run(record.path, ["status", "--porcelain"])
				const head = yield* run(record.path, ["rev-parse", "HEAD"])
				const on = yield* run(record.path, ["symbolic-ref", "--short", "-q", "HEAD"])
				const tip = yield* run(record.top, ["rev-parse", "--verify", `refs/heads/${record.branch}`])
				const untouched =
					status.code === 0 &&
					line(status) === "" &&
					head.code === 0 &&
					line(head) === record.base &&
					on.code === 0 &&
					line(on) === record.branch &&
					tip.code === 0 &&
					line(tip) === record.base
				if (!untouched) {
					return yield* settled("kept")
				}
				// without --force git itself refuses a worktree that holds anything changed or untracked
				const removed = yield* run(record.top, ["worktree", "remove", record.path])
				if (removed.code !== 0) {
					return yield* settled("kept")
				}
				// the branch still points where it began: dropping it drops no commit
				yield* run(record.top, ["branch", "-D", record.branch])
				return yield* settled("cleared")
			}),

		work,
		patch,

		/**
		 * The sessions whose work Kira has not taken as it now is, each with its work. One that
		 * may still be worked in is read every time; one that ended is read once more, as it
		 * was left, and never again.
		 */
		unworked: (only?: (session: string) => boolean) =>
			Effect.gen(function* () {
				const names = Option.getOrElse(
					yield* attempt(() => readdir(worktreesPath())),
					(): Array<string> => [],
				)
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

		/** Kira took what a session's work changed, or will never take it: it is not said again as it is. */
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

		/** The places Kira has not taken yet, each with its session. */
		unsaid: Effect.gen(function* () {
			const names = Option.getOrElse(
				yield* attempt(() => readdir(worktreesPath())),
				(): Array<string> => [],
			)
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

		/** Kira took a session's place, or will never take it: it is not said again. */
		said: (session: string, place: SessionPlace) =>
			Effect.gen(function* () {
				const record = yield* read(session)
				if (record === undefined) {
					return
				}
				// nothing is left of a cleared one once Kira knows
				yield* record.state === "cleared"
					? forget(session)
					: write(session, { ...record, said: JSON.stringify(place) })
			}),
	}
}

export type Places = ReturnType<typeof makePlaces>
