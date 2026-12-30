import { holdsSecret, PATCH_MOST, WORK_FILES_MOST } from "@kira/board/MachineWords"
import type { FilePatch, SessionWork, WorkFile } from "@kira/board/MachineWords"
import * as Schema from "effect/Schema"

// What a session on the agents' host changed in its workspace, by its edit tool or by its
// commands alike: the host saves the workspace when each turn (a run) ends, and says what each
// run changed against the save it began from, with a unified diff of the text files. kira
// keeps none of it: a page asks, and is answered from the host then.
//
// The host answers run by run. The session's whole change is put together here: its files,
// from the first run that touched each to the last; and one file's text before the session,
// by undoing each run's change to it, newest first, from its text now.

/** One run of a session, as the host lists them: only what is read here. */
export const HostRun = Schema.Struct({
	id: Schema.String,
	status: Schema.String,
	/** where its newest event stands in the session's; null or left out where the host does not say */
	last_event_seq: Schema.optionalKey(Schema.NullOr(Schema.Int)),
})
export type HostRun = typeof HostRun.Type

/** A run still going: its changes are saved when it stops, and the host says none until then. */
export const runGoing = (run: HostRun) =>
	run.status === "queued" || run.status === "running" || run.status === "requires_action"

/** What one run changed, as the host says it: only what is read here. */
export const HostRunDiff = Schema.Struct({
	/** the save it began from; null when nothing was saved before it */
	base_commit_id: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** the save it left; null while nothing is */
	commit_id: Schema.optionalKey(Schema.NullOr(Schema.String)),
	files: Schema.Array(
		Schema.Struct({
			path: Schema.String,
			status: Schema.Literals(["added", "modified", "deleted"]),
		}),
	),
	file_count: Schema.Int,
	patch: Schema.String,
	patch_truncated: Schema.Boolean,
})
export type HostRunDiff = typeof HostRunDiff.Type

/** A file of the session's workspace now, as the host reads it. */
export const HostFile = Schema.Struct({
	encoding: Schema.Literals(["utf8", "base64"]),
	content: Schema.String,
})
export type HostFile = typeof HostFile.Type

/** One entry of a folder of the session's saved workspace, as the host lists it. */
const HostEntry = Schema.Struct({
	type: Schema.Literals(["file", "directory", "symlink"]),
	name: Schema.String,
	path: Schema.String,
	size: Schema.NullOr(Schema.Int),
})
type HostEntry = typeof HostEntry.Type
/** A page of a folder: its entries by name, and the cursor for the next page. */
export const HostFolder = Schema.Struct({
	data: Schema.Array(HostEntry),
	next_page: Schema.NullOr(Schema.String),
})
export type HostFolder = typeof HostFolder.Type
/** The lines of the saved files that hold a text. */
export const HostSearch = Schema.Struct({
	matches: Schema.Array(
		Schema.Struct({ path: Schema.String, line: Schema.Int, text: Schema.String }),
	),
	truncated: Schema.Boolean,
})
export type HostSearch = typeof HostSearch.Type

/** One hunk of a unified diff: where it stands on each side, and its lines with their marks. */
interface Hunk {
	readonly oldStart: number
	readonly newStart: number
	readonly newLines: number
	/** each line with its mark: " " both sides, "-" the old only, "+" the new only */
	readonly lines: ReadonlyArray<string>
	/** the old side's last line has no newline after it */
	readonly oldNoEol: boolean
	/** the new side's last line has no newline after it */
	readonly newNoEol: boolean
}

const HUNK_HEAD = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u
const NO_EOL = String.raw`\ No newline at end of file`

/** The path a file header names, without its a/ or b/; null for /dev/null. */
const headerPath = (line: string): string | null => {
	const named = line.slice(4).split("\t")[0] ?? ""
	if (named === "/dev/null") {
		return null
	}
	return named.startsWith("a/") || named.startsWith("b/") ? named.slice(1) : named
}

/** Each file's hunks by path, or null when any of its hunks was cut short. */
const hunksByPath = (
	patch: string,
	files: HostRunDiff["files"] = [],
): ReadonlyMap<string, ReadonlyArray<Hunk> | null> => {
	const found = new Map<string, Array<Hunk> | null>()
	const lines = patch.split("\n")
	const fileAt = (index: number) => {
		const old = lines[index] ?? ""
		const next = lines[index + 1] ?? ""
		return old.startsWith("--- ") && next.startsWith("+++ ")
			? (headerPath(next) ?? headerPath(old))
			: null
	}
	let path: string | null = null
	let at = 0
	while (at < lines.length) {
		const line = lines[at] ?? ""
		const file = fileAt(at)
		if (file !== null) {
			path = file
			at += 2
			continue
		}
		const head = HUNK_HEAD.exec(line)
		if (head === null || path === null) {
			at += 1
			continue
		}
		const oldCount = head[2] === undefined ? 1 : Number(head[2])
		const newCount = head[4] === undefined ? 1 : Number(head[4])
		const body: Array<string> = []
		let oldSeen = 0
		let newSeen = 0
		let oldNoEol = false
		let newNoEol = false
		at += 1
		while (at < lines.length && (oldSeen < oldCount || newSeen < newCount)) {
			const each = lines[at] ?? ""
			const mark = each[0]
			// A removal and addition can look like a file header. A new file also starts a hunk.
			const next = mark === "-" ? fileAt(at) : null
			if (
				next !== null &&
				next !== path &&
				HUNK_HEAD.test(lines[at + 2] ?? "") &&
				files.some((entry) => entry.path === next)
			) {
				break
			}
			if (mark === " " || mark === "-" || mark === "+") {
				body.push(each)
				oldSeen += mark === "+" ? 0 : 1
				newSeen += mark === "-" ? 0 : 1
			} else if (each === NO_EOL) {
				// it follows the line it speaks of
				const last = body.at(-1)?.[0]
				oldNoEol ||= last === "-" || last === " "
				newNoEol ||= last === "+" || last === " "
			} else {
				break
			}
			at += 1
		}
		// a newline marker after a hunk's last line
		if (lines[at] === NO_EOL) {
			const last = body.at(-1)?.[0]
			oldNoEol ||= last === "-" || last === " "
			newNoEol ||= last === "+" || last === " "
			at += 1
		}
		const previous = found.get(path)
		if (oldSeen !== oldCount || newSeen !== newCount || previous === null) {
			found.set(path, null)
			continue
		}
		const hunks = previous ?? []
		hunks.push({
			oldStart: Number(head[1]),
			newStart: Number(head[3]),
			newLines: newCount,
			lines: body,
			oldNoEol,
			newNoEol,
		})
		found.set(path, hunks)
	}
	return found
}

/** A text as its lines, and whether its last line ends in a newline. */
const linesOf = (text: string) => {
	if (text === "") {
		return { lines: [] as Array<string>, eol: true }
	}
	const lines = text.split("\n")
	const eol = lines.at(-1) === ""
	return { lines: eol ? lines.slice(0, -1) : lines, eol }
}

/**
 * A file's text before a run, from its text after it and the run's hunks for it; null when the
 * hunks do not stand where they say in that text (it was changed since, or the hunks are not
 * this text's).
 */
const undone = (after: string, hunks: ReadonlyArray<Hunk> | null): string | null => {
	if (hunks === null) {
		return null
	}
	const { lines, eol: afterEol } = linesOf(after)
	let eol = afterEol
	const parts: Array<Array<string>> = []
	let next = 0
	for (const hunk of hunks) {
		const newSide = hunk.lines.flatMap((line) => (line[0] === "-" ? [] : [line.slice(1)]))
		const oldSide = hunk.lines.flatMap((line) => (line[0] === "+" ? [] : [line.slice(1)]))
		// a hunk with no new lines says where they would be: after its start
		const from = hunk.newLines === 0 ? hunk.newStart : hunk.newStart - 1
		if (
			from < next ||
			from > lines.length ||
			newSide.some((line, at) => line !== lines[from + at])
		) {
			return null
		}
		parts.push(lines.slice(next, from), oldSide)
		next = from + newSide.length
		// a hunk that reaches the end of the text says how the end stood before
		if (next === lines.length) {
			eol = !hunk.oldNoEol
		}
	}
	parts.push(lines.slice(next))
	const before = parts.flat()
	return before.length === 0 ? "" : `${before.join("\n")}${eol ? "\n" : ""}`
}

/** A file's text before its change, from its text after it and the change's hunks alone, with no header; null when they are not this text's. */
export const textBefore = (after: string, hunks: string): string | null => {
	const parsed = hunksByPath(`--- a/file\n+++ b/file\n${hunks}`).get("/file")
	return parsed === undefined ? after : undone(after, parsed)
}

/** How many lines a run's hunks for a file add and remove. */
const counted = (hunks: ReadonlyArray<Hunk>) => {
	let added = 0
	let removed = 0
	for (const hunk of hunks) {
		for (const line of hunk.lines) {
			added += line[0] === "+" ? 1 : 0
			removed += line[0] === "-" ? 1 : 0
		}
	}
	return { added, removed }
}

/**
 * What a session's runs changed, oldest run first: each file once, from what the first run that
 * touched it found to what the last left. One made and then removed in the session is not
 * listed. Lines are what its runs added and removed, summed; not counted where a run left its
 * text out of the diff (binary, too large), or where its name says it holds a secret.
 */
export const workOf = (
	/** each with the run it is of, which then marks the version it left each of its files at */
	diffs: ReadonlyArray<HostRunDiff & { readonly run?: string }>,
): SessionWork => {
	const files = new Map<
		string,
		{
			first: "added" | "modified" | "deleted"
			last: "added" | "modified" | "deleted"
			lines: { added: number; removed: number } | null
			mark: string | undefined
		}
	>()
	let unlisted = 0
	for (const diff of diffs) {
		const hunks = hunksByPath(diff.patch, diff.files)
		unlisted += Math.max(0, diff.file_count - diff.files.length)
		for (const file of diff.files) {
			// git's own folder is never anyone's change: a clone puts a whole one in a run
			if (/(?:^|\/)\.git(?:\/|$)/u.test(file.path)) {
				continue
			}
			const own = hunks.get(file.path)
			const lines = own ? counted(own) : null
			const was = files.get(file.path)
			files.set(file.path, {
				first: was?.first ?? file.status,
				last: file.status,
				mark: diff.run,
				lines:
					(was !== undefined && was.lines === null) || lines === null
						? null
						: {
								added: (was?.lines?.added ?? 0) + lines.added,
								removed: (was?.lines?.removed ?? 0) + lines.removed,
							},
			})
		}
	}
	const listed = [...files].flatMap(([path, file]): ReadonlyArray<WorkFile> => {
		if (file.first === "added" && file.last === "deleted") {
			return []
		}
		const kind = file.first === "added" ? "added" : file.last === "deleted" ? "removed" : "changed"
		return [
			{
				path,
				kind,
				lines: holdsSecret(path) ? null : file.lines,
				...(file.mark === undefined ? {} : { mark: file.mark }),
			},
		]
	})
	return {
		files: listed.slice(0, WORK_FILES_MOST),
		more: Math.max(0, listed.length - WORK_FILES_MOST) + unlisted,
	}
}

/** What a page says when a file's text before the session can't be put back together. */
export const NOT_PUT_TOGETHER =
	"Its change could not be put together from what the agent service saved. Ask its agent for the diff."
/** What a page says of a file while the session's turn is still going. */
export const TURN_GOING = "Its turn is still going: its change shows here once the turn ends."

/**
 * One file's change over the whole session: its text now (null when it is gone), and each run's
 * diff that touched it, newest first, undone in turn to reach its text before the session.
 */
export const fileChange = (
	path: string,
	now: HostFile | null,
	diffsNewestFirst: ReadonlyArray<HostRunDiff>,
): FilePatch => {
	if (holdsSecret(path)) {
		return { _tag: "Hidden", why: "Its name says it holds a secret, so kira never reads it." }
	}
	if (now !== null && now.encoding === "base64") {
		return { _tag: "Binary" }
	}
	const after = now?.content ?? ""
	let text = after
	for (const diff of diffsNewestFirst) {
		if (!diff.files.some((file) => file.path === path)) {
			continue
		}
		const hunks = hunksByPath(diff.patch, diff.files).get(path)
		// listed, and its text left out of the diff: binary, too large, or past the diff's room
		if (hunks === undefined) {
			return { _tag: "TooLarge" }
		}
		const before = undone(text, hunks)
		if (before === null) {
			return { _tag: "Failed", why: NOT_PUT_TOGETHER }
		}
		text = before
	}
	return text.length + after.length > PATCH_MOST
		? { _tag: "TooLarge" }
		: { _tag: "Shown", before: text, after }
}
