import type { CodeSession } from "@kira/board/CodeSessions"
import { SessionWork } from "@kira/board/MachineWords"
import type { FilePatch } from "@kira/board/MachineWords"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { ReadPatch } from "./CodeRun.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Diff } from "./ui/uicontext/components/Diff.ts"
import { DiffStat } from "./ui/uicontext/components/DiffStat.ts"
import type { DiffStatOptions } from "./ui/uicontext/components/DiffStat.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// What a session on a person's machine changed, as its machine last read its worktree: the
// files against where its branch began, with line counts. Kira keeps the names and counts
// only. The person whose session and machine it is opens a file to read its change: its two
// texts are read from the machine then, drawn, and kept nowhere.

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

/** What the panel says above a hosted session's files: what they are, and that each opens. */
export const hostedWorkNote = (work: SessionWork): string =>
	`Every file its agent changed in this session, with its edit tool or its commands, as the agent service saved it when each turn ended. Open a file to read its change.${
		work.more > 0 ? ` There are ${work.more} more files than shown.` : ""
	}`

/** What the panel says above the files: to its person, that a file opens; to anyone else, why not. */
export const workNote = (shown: WorkShown, mine = false): string => {
	switch (shown._tag) {
		case "none": {
			return ""
		}
		case "unread": {
			return "It works in its folder itself, not in a worktree of its own, so there is nothing to compare its work with. What it changed is in that folder on its machine."
		}
		case "files": {
			return `What its work changed against where its branch began, as its machine last read it. kira keeps the names and line counts only. ${
				mine
					? "Open a file to read its change: it is read from your machine then, and not kept."
					: "Only its person opens a file here: it is read from their machine."
			}${shown.work.more > 0 ? ` There are ${shown.work.more} more files than shown.` : ""}`
		}
	}
}

/**
 * The file its person opened, as far as it is read:
 *
 * - `Closed`: none: the list shows.
 * - `Loading`: asked of its machine, not answered yet.
 * - `Shown`: its text where the branch began, and now.
 * - `TooLarge`, `Binary`: its machine would not send it, and why is said.
 * - `Hidden`: its name says it holds a secret, so nobody opened it.
 * - `Failed`: it could not be read: the machine's words, or the server's.
 */
export const Opened = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Loading", { path: Schema.String }),
	Schema.TaggedStruct("Shown", {
		path: Schema.String,
		before: Schema.String,
		after: Schema.String,
	}),
	Schema.TaggedStruct("TooLarge", { path: Schema.String }),
	Schema.TaggedStruct("Binary", { path: Schema.String }),
	Schema.TaggedStruct("Hidden", { path: Schema.String, why: Schema.String }),
	Schema.TaggedStruct("Failed", { path: Schema.String, why: Schema.String }),
])
export type Opened = typeof Opened.Type

/** A file as its machine answered for it. */
export const openedOf = (path: string, patch: FilePatch): Opened => ({ path, ...patch })

/**
 * What is said in place of a file's change when there is none to draw; nothing for one that is
 * drawn. `hosted`: its session is on the agents' host, read from what the host saved.
 */
export const openedWords = (opened: Opened, hosted = false): string => {
	switch (opened._tag) {
		case "Closed":
		case "Shown": {
			return ""
		}
		case "Loading": {
			return hosted ? "Reading it from the agent service…" : "Reading it from its machine…"
		}
		case "TooLarge": {
			return hosted
				? "It is too large to show here. Ask its agent for the diff."
				: "It is too large to show here. Open it on its machine."
		}
		case "Binary": {
			return hosted
				? "It is not text, so there are no lines to show."
				: "It is not text, so there are no lines to show. Open it on its machine."
		}
		case "Hidden": {
			return opened.why
		}
		case "Failed": {
			return opened.why
		}
	}
}

/** What became of a file, beside its path: a renamed one says what it was called. */
export const workKindWords = (file: SessionWork["files"][number]): string =>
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
	// a path that opens: a button as wide as its words, which wrap as a path's do
	opens: {
		justifyContent: "flex-start",
		height: "auto",
		minHeight: 0,
		paddingInline: 0,
		paddingBlock: space.xs,
		textAlign: "start",
		whiteSpace: "normal",
		fontWeight: "inherit",
		textDecorationLine: { default: "none", ":hover": "underline" },
	},
	file: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	fileHead: { display: "flex", alignItems: "center", gap: space.md, minWidth: 0 },
	unread: { display: "flex", flexDirection: "column", gap: space.xs, minWidth: 0 },
	said: { margin: 0, fontSize: font.sm },
})

/**
 * The files a session's work changed, one to a row: its path, what became of it, its lines.
 * With `open`, each path is a button that opens the file: only its person is given one.
 */
export const WorkFiles = <M>(
	h: Html.H<M>,
	work: SessionWork,
	open?: (path: string) => M,
	label = "Files this session changed",
) =>
	h.ul.attrs({ "aria-label": label, ...sx(styles.list) }).children(
		work.files.map((file) =>
			h.li.attrs({ "aria-label": workFileWords(file), ...sx(styles.row) }).children(
				open === undefined
					? h.span
							.attrs(sx(styles.path, file.kind === "removed" && styles.gone))
							.children(file.path)
					: Button(h, {
							size: "sm",
							emphasis: "ghost",
							style: [styles.path, styles.opens, file.kind === "removed" && styles.gone],
						})
							.attrs({ "aria-label": `Read the change to ${file.path}` })
							.on("click", open(file.path))
							.children(file.path),
				h.span
					.attrs(sx(styles.kind, file.kind === "renamed" && styles.was))
					.children(workKindWords(file)),
				file.lines === null
					? h.span.attrs(sx(styles.kind)).children("not counted")
					: WorkLines(h, { additions: file.lines.added, deletions: file.lines.removed }),
			),
		),
	)

const WorkChangesMessage = UiSchema.TaggedEnum({
	ClickedFile: { path: Schema.String },
	Read: { path: Schema.String, opened: Opened },
	ClickedBack: {},
})

/**
 * A machine session's changed files, and the one its person opened. The list shows until a
 * file is opened; an opened file takes the list's place, full width, with a way back to it,
 * so on a phone the change is read across the whole screen.
 */
export const WorkChanges = Html.component({
	name: "WorkChanges",
	props: Schema.Struct({
		/** the session whose work this is */
		session: Schema.String,
		work: SessionWork,
		/** the reader is the person whose session and machine it is: only they open a file */
		mine: Schema.Boolean,
		/** a session on the agents' host: any member opens a file, read from what the host saved */
		hosted: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ opened: Opened }),
	message: WorkChangesMessage,
}).make({
	init: () => ({ opened: { _tag: "Closed" } }),
	update: ($, message) =>
		WorkChangesMessage.match(message, {
			ClickedFile: ({ path }) =>
				$.props.mine || $.props.hosted === true
					? $.evolve({ opened: { _tag: "Loading", path } }).run(
							ReadPatch.make({
								id: $.props.session,
								path,
								...($.props.hosted === true ? { hosted: true } : {}),
							}).pipe(
								Command.match({
									onSuccess: (patch) =>
										WorkChangesMessage.Read({ path, opened: openedOf(path, patch) }),
									onFailure: (why) =>
										WorkChangesMessage.Read({ path, opened: { _tag: "Failed", path, why } }),
								}),
							),
						)
					: $.model,
			// an answer for a file no longer waited on (another was opened, or the list) goes nowhere
			Read: ({ path, opened }) =>
				$.model.opened._tag === "Loading" && $.model.opened.path === path
					? $.evolve({ opened })
					: $.model,
			ClickedBack: () => $.evolve({ opened: { _tag: "Closed" } }),
		}),
	view: (h, model) => {
		const opened = model.opened
		if (opened._tag === "Closed") {
			return WorkFiles(
				h,
				h.props.work,
				h.props.mine || h.props.hosted === true
					? (path) => WorkChangesMessage.ClickedFile({ path })
					: undefined,
			)
		}
		const file = h.props.work.files.find((each) => each.path === opened.path)
		const words = openedWords(opened, h.props.hosted === true)
		return h.section
			.attrs({ "aria-label": `The change to ${opened.path}`, ...sx(styles.file) })
			.children(
				h.div
					.attrs(sx(styles.fileHead))
					.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", WorkChangesMessage.ClickedBack())
							.children("Back to the files"),
						file !== undefined && h.span.attrs(sx(styles.kind)).children(workKindWords(file)),
					),
				opened._tag === "Shown"
					? Diff(h, {
							key: `patch:${opened.path}`,
							props: {
								id: `${h.props.session}:${opened.path}`,
								agentId: `code-patch:${h.props.session}`,
								before: opened.before,
								after: opened.after,
								title: opened.path,
								layout: "unified",
							},
						})
					: h.div.attrs(sx(styles.unread)).children(
							h.span.attrs(sx(styles.path)).children(opened.path),
							h.p
								.attrs({
									role: opened._tag === "Failed" ? "alert" : "status",
									...sx(styles.kind, styles.said),
								})
								.children(words),
						),
			)
	},
})
