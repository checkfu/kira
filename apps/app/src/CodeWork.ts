import type { CodeSession } from "@kira/board/CodeSessions"
import type { SessionWork } from "@kira/board/MachineWords"
import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { DiffStat } from "./ui/uicontext/components/DiffStat.ts"
import type { DiffStatOptions } from "./ui/uicontext/components/DiffStat.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What a session on a person's machine changed, as its machine last read its worktree: the
// files against where its branch began, with line counts. Kira never holds what a file
// holds: a file is opened on its machine, and the panel says where.

type Place = CodeSession["place"]

/**
 * What the Changes panel of a session on a machine has to show:
 *
 * - `none`: nothing to open: its machine has not said, or it changed nothing.
 * - `unread`: it works in a folder that is not a worktree of its own, so there is nothing to
 *   compare with, and the panel says so.
 *
 * Where it works is said once, above its terminal: the panel does not say the path again.
 * - `files`: the files its work changed.
 */
export type WorkShown =
	| { readonly _tag: "none" }
	| { readonly _tag: "unread" }
	| { readonly _tag: "files"; readonly work: SessionWork }

export const workShown = (place: Place, work: SessionWork | null): WorkShown => {
	if (place?._tag === "Folder") {
		return { _tag: "unread" }
	}
	if (work === null || work.files.length === 0) {
		return { _tag: "none" }
	}
	return { _tag: "files", work }
}

/** How many files it changed, the ones past what a reading holds too. */
export const workCount = (work: SessionWork): number => work.files.length + work.more

/** The lines its work added and removed, over the files whose lines were counted. */
export const workTotal = (work: SessionWork) =>
	work.files.reduce(
		(sum, file) => ({
			additions: sum.additions + (file.lines?.added ?? 0),
			deletions: sum.deletions + (file.lines?.removed ?? 0),
		}),
		{ additions: 0, deletions: 0 },
	)

const KIND: Readonly<Record<SessionWork["files"][number]["kind"], string>> = {
	added: "new",
	changed: "changed",
	removed: "removed",
	renamed: "renamed",
}

/** A file in a sentence, for whoever cannot see the row: "src/a.ts, changed". */
export const workFileWords = (file: SessionWork["files"][number]): string =>
	file.kind === "renamed" && file.from !== undefined
		? `${file.path}, renamed from ${file.from}`
		: `${file.path}, ${KIND[file.kind]}`

/** What the panel says above the files. */
export const workNote = (shown: WorkShown): string => {
	switch (shown._tag) {
		case "none": {
			return ""
		}
		case "unread": {
			return "It works in its folder itself, not in a worktree of its own, so there is nothing to compare its work with. What it changed is in that folder on its machine."
		}
		case "files": {
			return `What its work changed against where its branch began, as its machine last read it. Kira keeps the names and line counts only. To read a change, open the file on its machine.${
				shown.work.more > 0 ? ` There are ${shown.work.more} more files than shown.` : ""
			}`
		}
	}
}

/** What became of a file, beside its path: a renamed one says what it was called. */
const kindWords = (file: SessionWork["files"][number]): string =>
	file.kind === "renamed" && file.from !== undefined ? `renamed from ${file.from}` : KIND[file.kind]

/**
 * A change's size with no count that is zero: "+12 −3", "−40", and nothing at all for a
 * change of no lines (a file only renamed), where "+0 −0" would read as a count.
 */
export const WorkLines = <M>(h: Html.H<M>, lines: DiffStatOptions) =>
	lines.additions === 0 && lines.deletions === 0 ? false : DiffStat(h, { ...lines, hideZero: true })

const styles = stylex.create({
	list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	row: {
		display: "flex",
		alignItems: "baseline",
		gap: space.md,
		paddingBlock: space.xs,
		minWidth: 0,
	},
	path: {
		flex: "1 1 auto",
		minWidth: 0,
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	gone: { textDecorationLine: "line-through", color: color.muted },
	kind: { flexShrink: 0, fontSize: font.xs, color: color.muted },
	// an old name is a path too: it gives way and breaks anywhere, never the row
	was: { flexShrink: 1, minWidth: 0, overflowWrap: "anywhere", textAlign: "end" },
})

/** The files a session's work changed, one to a row: its path, what became of it, its lines. */
export const WorkFiles = <M>(h: Html.H<M>, work: SessionWork) =>
	h.ul
		.attrs({ "aria-label": "Files this session changed", ...sx(styles.list) })
		.children(
			work.files.map((file) =>
				h.li
					.attrs({ "aria-label": workFileWords(file), ...sx(styles.row) })
					.children(
						h.span
							.attrs(sx(styles.path, file.kind === "removed" && styles.gone))
							.children(file.path),
						h.span
							.attrs(sx(styles.kind, file.kind === "renamed" && styles.was))
							.children(kindWords(file)),
						file.lines === null
							? h.span.attrs(sx(styles.kind)).children("not counted")
							: WorkLines(h, { additions: file.lines.added, deletions: file.lines.removed }),
					),
			),
		)
