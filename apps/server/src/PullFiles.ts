import { holdsSecret, PATCH_MOST, WORK_FILES_MOST } from "@kira/board/MachineWords"
import type { FilePatch, SessionWork, WorkFile } from "@kira/board/MachineWords"
import * as Effect from "effect/Effect"
import { Base64 } from "effect/encoding"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { getWith } from "./GitHubApi.ts"
import { textBefore } from "./HostWork.ts"
import type { SourceError } from "./ImportJob.ts"
import { asked } from "./PullFromHost.ts"
import type { ReadToken } from "./PullFromHost.ts"
import { textOf } from "./TextBytes.ts"

// The files a pull request changes, read from the code host for the person looking and kept nowhere.
// The host says each file's change as hunks, and its text at the head: its text before is put back
// together from the two. A file is read only as part of its pull request, at the version its reader
// was shown, so nothing else of the repository can be asked for here.

/** The host's most for a page. */
const PAGE = 100

const Changed = Schema.Struct({
	filename: Schema.String,
	previous_filename: Schema.optional(Schema.String),
	status: Schema.String,
	additions: Schema.Int,
	deletions: Schema.Int,
	/** the version of the file at the head; of a removed one, the last there was */
	sha: Schema.NullOr(Schema.String),
	/** its hunks; left out where it is not text, too large, or only renamed */
	patch: Schema.optional(Schema.String),
})
type Changed = typeof Changed.Type

/** A file's text as the host holds it: past a megabyte it gives none. */
const Contents = Schema.Struct({
	sha: Schema.String,
	encoding: Schema.String,
	content: Schema.String,
})

const KINDS = new Map<string, WorkFile["kind"]>([
	["added", "added"],
	["copied", "added"],
	["removed", "removed"],
	["renamed", "renamed"],
])

const isCounted = (file: Changed): boolean =>
	!holdsSecret(file.filename) && (file.patch !== undefined || file.additions + file.deletions > 0)

const shownAs = (file: Changed): WorkFile => ({
	path: file.filename,
	kind: KINDS.get(file.status) ?? "changed",
	...(file.status === "renamed" && file.previous_filename !== undefined
		? { from: file.previous_filename }
		: {}),
	lines: isCounted(file) ? { added: file.additions, removed: file.deletions } : null,
	...(file.sha === null ? {} : { mark: file.sha }),
})

type Get = ReturnType<typeof getWith>

const pageOf = (get: Get, repo: string, number: number, page: number) =>
	asked(
		get,
		`/repos/${repo}/pulls/${number}/files?per_page=${PAGE}&page=${page}`,
		Schema.Array(Changed),
	)

const reading = (tokenFor: ReadToken, repo: string) =>
	Effect.map(tokenFor(repo), (token) => getWith(token ?? null))

/** The files it changes, as many as a page of changes lists, of the `count` it has. */
export const filesOfPull = (
	tokenFor: ReadToken,
	repo: string,
	number: number,
	count: number,
): Effect.Effect<SessionWork, SourceError> =>
	Effect.gen(function* () {
		const get = yield* reading(tokenFor, repo)
		const pages = Math.ceil(Math.min(count, WORK_FILES_MOST) / PAGE)
		const read = yield* Effect.forEach(
			Array.from({ length: pages }, (_, index) => index + 1),
			(page) => pageOf(get, repo, number, page),
			{ concurrency: 2 },
		)
		const files = read.flat().map(shownAs)
		return { files, more: Math.max(0, count - files.length) }
	})

const MOVED: FilePatch = {
	_tag: "Failed",
	why: "It changed since you opened this page. Load the page again to read it as it is now.",
}
const HIDDEN: FilePatch = {
	_tag: "Hidden",
	why: "Its name says it holds a secret, so kira never reads it.",
}
const TOO_LARGE: FilePatch = { _tag: "TooLarge" }
const BINARY: FilePatch = { _tag: "Binary" }
const shownWithin = (before: string, after: string): FilePatch =>
	before.length + after.length > PATCH_MOST ? TOO_LARGE : { _tag: "Shown", before, after }

/** One file's change, at the version of it its reader was shown (`mark`) on the commit they were shown. */
export const fileOfPull = (
	tokenFor: ReadToken,
	contentsFor: ReadToken,
	repo: string,
	number: number,
	want: { readonly path: string; readonly head: string; readonly mark: string },
): Effect.Effect<FilePatch, SourceError> =>
	Effect.gen(function* () {
		if (holdsSecret(want.path)) {
			return HIDDEN
		}
		const get = yield* reading(tokenFor, repo)
		let file: Changed | undefined
		for (let page = 1; page <= WORK_FILES_MOST / PAGE && file === undefined; page += 1) {
			const read = yield* pageOf(get, repo, number, page)
			file = read.find((each) => each.filename === want.path)
			if (read.length < PAGE) {
				break
			}
		}
		if (file === undefined || file.sha !== want.mark) {
			return MOVED
		}
		const counted = file.additions + file.deletions
		if (file.patch === undefined && counted > 0) {
			return TOO_LARGE
		}
		if (file.status === "removed") {
			const before = file.patch === undefined ? null : textBefore("", file.patch)
			return before === null ? BINARY : shownWithin(before, "")
		}
		const path = file.filename.split("/").map(encodeURIComponent).join("/")
		const now = yield* asked(
			yield* reading(contentsFor, repo),
			`/repos/${repo}/contents/${path}?ref=${want.head}`,
			Contents,
		)
		if (now.sha !== want.mark) {
			return MOVED
		}
		if (now.encoding !== "base64") {
			return TOO_LARGE
		}
		const bytes = Result.getOrUndefined(Base64.decode(now.content))
		const after = bytes === undefined ? undefined : textOf(bytes)
		if (after === undefined) {
			return BINARY
		}
		// with no hunks its text is as it was: it has a new name, or may be run now
		const before = file.patch === undefined ? after : textBefore(after, file.patch)
		return before === null ? MOVED : shownWithin(before, after)
	})
