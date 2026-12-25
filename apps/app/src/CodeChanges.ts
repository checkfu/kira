import {
	callStates,
	changedNothing,
	pathIn,
	toldChanges,
	withOneOpening,
} from "@kira/board/CodeFeed"
import type { CodeEvent } from "@kira/board/CodeFeed"
import type { ChangedFile } from "./ui/uicontext/components/Diff.ts"

// What a session's agent did to its files, folded from its feed: each file's
// text as far as the session shows it. Not a diff of any branch. A write gives
// a file's whole text; a later edit applies to it where its text is found once,
// and otherwise shows as a change of its own. A position is never guessed.

/** The most files a page folds. */
export const CHANGED_FILES_MOST = 200
/** The most characters a page folds, all files together. */
const CHANGED_TEXT_MOST = 2_000_000

/** Between edits shown on their own, in a file's before and after alike. */
export const UNPLACED = "⋯"

interface SessionChanges {
	readonly files: ReadonlyArray<ChangedFile>
	/** some changes were left out: past CHANGED_FILES_MOST files, or CHANGED_TEXT_MOST characters */
	readonly more: boolean
	/** some text was cut short by the feed */
	readonly cut: boolean
}

interface FileState {
	/** "" once the session wrote it whole (what it held before is unknown); null while only edits are seen */
	before: string | null
	/** its whole text now, as far as the session shows it; null while only edits are seen */
	known: string | null
	/** edits not placed in a known text */
	readonly loose: Array<{ readonly before: string; readonly after: string }>
}

/** A piece of a file ending in a newline: where an edit stops says nothing of the file's last line. */
const piece = (text: string) => (text === "" || text.endsWith("\n") ? text : `${text}\n`)

/** A file's whole text, if known, then its unplaced edits, each after a line of its own. */
const joined = (whole: string | null, loose: ReadonlyArray<string>) =>
	loose.length === 0
		? (whole ?? "")
		: [...(whole === null ? [] : [whole]), ...loose].map(piece).join(`${UNPLACED}\n`)

/** Where `part` stands in `text`, when it stands there exactly once. */
const onlyPlace = (text: string, part: string): number | undefined => {
	if (part === "") {
		return undefined
	}
	const first = text.indexOf(part)
	return first === -1 || text.indexOf(part, first + 1) !== -1 ? undefined : first
}

/**
 * The files a session's events changed, in the order first changed. A call
 * that failed, was denied, or still waits on a yes changed nothing, and is left out.
 */
export const changesOf = (
	events: ReadonlyArray<CodeEvent>,
	/** where the repository is cloned on the host, as /workspace/<name>; paths under it are shown from its top */
	root?: string,
): SessionChanges => {
	const stateOf = callStates(events)
	const stands = toldChanges(events)
	const files = new Map<string, FileState>()
	let more = false
	let cut = false
	let size = 0
	for (const event of events) {
		const change = event.change
		if (
			change === undefined ||
			change === null ||
			!stands(event) ||
			changedNothing(stateOf(event))
		) {
			continue
		}
		const added = change.edits.reduce(
			(sum, edit) => sum + edit.before.length + edit.after.length,
			0,
		)
		if (
			size + added > CHANGED_TEXT_MOST ||
			(!files.has(change.path) && files.size >= CHANGED_FILES_MOST)
		) {
			more = true
			continue
		}
		size += added
		cut ||= change.cut
		const state =
			files.get(change.path) ??
			(() => {
				const fresh: FileState = { before: change.whole ? "" : null, known: null, loose: [] }
				files.set(change.path, fresh)
				return fresh
			})()
		if (change.whole) {
			state.before ??= ""
			state.known = change.edits[0]?.after ?? ""
			continue
		}
		for (const edit of change.edits) {
			const at = state.known === null ? undefined : onlyPlace(state.known, edit.before)
			if (state.known !== null && at !== undefined) {
				state.known = `${state.known.slice(0, at)}${edit.after}${state.known.slice(at + edit.before.length)}`
			} else {
				state.loose.push(edit)
			}
		}
	}
	return {
		files: [...files].map(([path, state]): ChangedFile => {
			const looseBefore = state.loose.map((edit) => edit.before)
			const looseAfter = state.loose.map((edit) => edit.after)
			return {
				path: pathIn(path, root),
				before: joined(state.before, looseBefore),
				// a write does not say whether the file was there before: no status is claimed
				after: joined(state.known, looseAfter),
				...(state.loose.length === 0 ? {} : { piece: true }),
			}
		}),
		more,
		cut,
	}
}

/**
 * The turn in which a session's agent first changed a file, by the id of the message that began
 * it; null while it has changed none. A call that failed, was denied, or still waits changed nothing.
 */
export const firstChangedIn = (events: ReadonlyArray<CodeEvent>): string | null => {
	const stateOf = callStates(events)
	let turn: string | null = null
	for (const event of withOneOpening(events)) {
		if (event.type === "user.message") {
			turn = event.id
		} else if (
			event.change !== undefined &&
			event.change !== null &&
			!changedNothing(stateOf(event))
		) {
			return turn
		}
	}
	return null
}
