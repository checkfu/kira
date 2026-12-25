import { SessionWork } from "@kira/board/MachineWords"
import { PullComment } from "@kira/board/PullComments"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Mount, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { markersOf, onLines } from "./CodeComments.ts"
import {
	DIFF_LAYOUTS,
	DiffLayout,
	FIRST_LAYOUT,
	KeepDiffLayout,
	layoutNamed,
	ReadDiffLayout,
} from "./CodeDiffLayout.ts"
import { openedOf, workFileWords, workKindWords, WorkLines, workTotal } from "./CodeWork.ts"
import type { Opened } from "./CodeWork.ts"
import { readFailed } from "./Kira.ts"
import { plural } from "./Plural.ts"
import { OfPull, PullFile } from "./PullAtHost.ts"
import { PullTalk } from "./PullTalk.ts"
import { quietList } from "./QuietRow.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Diff } from "./ui/uicontext/components/Diff.ts"
import { languageOfPath } from "./ui/uicontext/components/domain/Syntax.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { unreadWords } from "./CodeRun.ts"
import { stillOpen } from "./StillOpen.ts"

// The files a pull request changes, one to a row; a row opens to that file's change, drawn under it,
// with what was written on its lines. Each is read from the code host as it is opened.

type File = SessionWork["files"][number]

/** The page is narrow, as on a phone. */
const NARROW = "@container page (max-width: 639px)"

const styles = stylex.create({
	top: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		justifyContent: "space-between",
		gap: space.md,
		minHeight: 28,
	},
	// two columns do not fit a phone: the diff shows one, and there is nothing to choose
	layout: { display: { default: null, [NARROW]: "none" } },
	row: {
		justifyContent: "flex-start",
		flexWrap: "wrap",
		columnGap: space.md,
		width: "100%",
		height: "auto",
		minHeight: 32,
		paddingBlock: space.xs,
		textAlign: "start",
		fontWeight: "inherit",
		whiteSpace: "normal",
	},
	path: {
		flex: "1 1 240px",
		minWidth: 0,
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.fg,
		overflowWrap: "anywhere",
	},
	gone: { textDecorationLine: "line-through", color: color.muted },
	quiet: { fontSize: font.xs, color: color.muted, overflowWrap: "anywhere" },
	change: { paddingBlock: space.md },
	note: { margin: 0, fontSize: font.sm, color: color.muted },
})

/** What is said in place of a file's change when there is none to draw. */
const wordsOf = (opened: Exclude<Opened, { readonly _tag: "Closed" | "Shown" }>): string => {
	switch (opened._tag) {
		case "Loading": {
			return "Reading it from GitHub…"
		}
		case "TooLarge": {
			return "It is too large to show here. Open the pull request on GitHub to read it."
		}
		case "Binary": {
			return "It is not text, so there are no lines to show."
		}
		case "Hidden":
		case "Failed": {
			return opened.why
		}
	}
}

const Message = UiSchema.TaggedEnum({
	ToggledFile: { path: Schema.String },
	/** what is written on a line of the open file; pressed again, it shuts */
	ToggledLine: { line: Schema.Int },
	PickedLayout: { layout: DiffLayout },
	ReadLayout: { layout: DiffLayout },
})

export const PullFiles = Html.component({
	name: "PullFiles",
	reads: { locale: localeSource },
	props: Schema.Struct({
		of: OfPull,
		/** the commit these are the files of */
		head: Schema.String,
		work: SessionWork,
		comments: Schema.Array(PullComment),
		replies: Schema.Boolean,
	}),
	model: Schema.Struct({
		open: Schema.NullOr(Schema.String),
		line: Schema.NullOr(Schema.Int),
		layout: DiffLayout,
	}),
	message: Message,
	queries: {
		file: {
			query: PullFile,
			args: ({ props, model }) => {
				const file = props.work.files.find(({ path }) => path === model.open)
				return file?.mark === undefined
					? undefined
					: { of: props.of, path: file.path, head: props.head, mark: file.mark }
			},
		},
	},
}).make({
	init: () => ({ open: null, line: null, layout: FIRST_LAYOUT }),
	update: ($, message) =>
		Message.match(message, {
			ToggledFile: ({ path }) =>
				$.evolve({ open: $.model.open === path ? null : path, line: null }),
			ToggledLine: ({ line }) => $.evolve({ line: $.model.line === line ? null : line }),
			PickedLayout: ({ layout }) =>
				$.evolve({ layout }).run(KeepDiffLayout.make({ layout }).pipe(Command.asNoop)),
			ReadLayout: ({ layout }) => $.evolve({ layout }),
		}),
	view: (h, model) => {
		const { comments, head, of, replies, work } = h.props

		/** A file's change, once it is read: the answer held may still be another file's. */
		const openedNow = (file: File): Opened => {
			const answer = Option.getOrUndefined(
				Option.filter(stillOpen(h.queries.file), ({ path }) => path === file.path),
			)
			return answer !== undefined
				? openedOf(file.path, answer.patch)
				: file.mark === undefined || readFailed(h.queries.file)
					? {
							_tag: "Failed",
							path: file.path,
							why: Option.getOrElse(
								Option.map(AsyncResult.error(h.queries.file), unreadWords),
								() => "It could not be read. Open the pull request on GitHub to read it.",
							),
						}
					: { _tag: "Loading", path: file.path }
		}

		const change = (file: File) => {
			const opened = openedNow(file)
			if (opened._tag === "Closed") {
				return false
			}
			if (opened._tag !== "Shown") {
				return h.p
					.attrs({ role: opened._tag === "Failed" ? "alert" : "status", ...sx(styles.note) })
					.children(wordsOf(opened))
			}
			return Diff(h, {
				key: `change:${file.path}`,
				props: {
					id: `${head}:${file.path}`,
					agentId: "pull-change",
					before: opened.before,
					after: opened.after,
					title: file.path,
					language: languageOfPath(file.path),
					layout: model.layout,
					// whether a session's agent was sent one is that session's: here each is only there
					comments: markersOf(onLines(comments, file.path, opened)).map((marker) => ({
						...marker,
						resolved: false,
					})),
					openComment: model.line === null ? null : { side: "after", line: model.line },
				},
				onEmit: only({
					// its marker is named by its side and its line, and these are all on the new text
					OpenedComment: ({ comment }) =>
						Message.ToggledLine({ line: Number(comment.slice("after:".length)) }),
				}),
				slots: {
					thread:
						model.line === null
							? null
							: h.div.children(
									PullTalk(h, {
										key: `line:${file.path}:${model.line}`,
										props: { of, comments, on: { path: file.path, line: model.line }, replies },
									}),
								),
				},
			})
		}

		const row = (file: File) => {
			const open = file.path === model.open
			const said = comments.filter(({ path }) => path === file.path).length
			return h.li.key(file.path).children(
				Button(h, { size: "sm", emphasis: "ghost", style: styles.row })
					.attrs({
						"aria-expanded": open ? "true" : "false",
						"aria-label": `${workFileWords(file)}${said === 0 ? "" : `, ${plural(said, "comment")}`}`,
					})
					.on("click", Message.ToggledFile({ path: file.path }))
					.children(
						h.span
							.attrs(sx(styles.path, file.kind === "removed" && styles.gone))
							.children(file.path),
						said > 0 && h.span.attrs(sx(styles.quiet)).children(plural(said, "comment")),
						h.span.attrs(sx(styles.quiet)).children(workKindWords(file)),
						file.lines === null
							? h.span.attrs(sx(styles.quiet)).children("not counted")
							: WorkLines(h, { additions: file.lines.added, deletions: file.lines.removed }),
					),
				open && h.div.attrs(sx(styles.change)).children(change(file)),
			)
		}

		return h.section.attrs({ "aria-label": "Files it changes", ...sx(quietList.root) }).children(
			h.div
				.attrs(sx(styles.top))
				.onMount(ReadDiffLayout().pipe(Mount.map((layout) => Message.ReadLayout({ layout }))))
				.children(
					h.h2
						.attrs(sx(quietList.heading))
						.children(
							`${plural(work.files.length + work.more, "file")} `,
							WorkLines(h, workTotal(work)),
						),
					SegmentedControl(h, {
						key: "layout",
						label: "Layout",
						size: "sm",
						style: styles.layout,
						value: model.layout,
						options: DIFF_LAYOUTS,
						onChange: (value) => Message.PickedLayout({ layout: layoutNamed(value) }),
					}),
				),
			h.ul.attrs(sx(quietList.list)).children(work.files.map(row)),
			work.more > 0 &&
				h.p
					.attrs(sx(styles.note))
					.children(`${work.more} more than kira shows. Read them on GitHub.`),
		)
	},
})
