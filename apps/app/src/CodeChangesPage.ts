import * as stylex from "@stylexjs/stylex"
import type { SessionWork } from "@kira/board/MachineWords"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Head, Mount, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import {
	DIFF_LAYOUTS,
	DiffLayout,
	FIRST_LAYOUT,
	KeepDiffLayout,
	layoutNamed,
	ReadDiffLayout,
} from "./CodeDiffLayout.ts"
import { HostWork, SessionPatch } from "./CodeRun.ts"
import {
	hostedWorkNote,
	openedOf,
	openedWords,
	workCount,
	workFileWords,
	workKindWords,
	WorkLines,
	workNote,
	workShown,
	workTotal,
} from "./CodeWork.ts"
import type { Opened, WorkShown } from "./CodeWork.ts"
import { CodeGet, GetMe, readFailed } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { codeHref, codeSessionHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button, ButtonLink } from "./ui/uicontext/components/Button.ts"
import { Diff } from "./ui/uicontext/components/Diff.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A session's changes over the whole page: its files at the side, and the one being read beside
// them, its old text next to its new. On a phone the two take turns: the files, then the file
// opened from them, with a way back. Read from where the session's work is, and kept nowhere.

type File = SessionWork["files"][number]

/** What is being read: the files, with the first of them shown where there is room; or one opened. */
const Reading = Schema.Union([
	Schema.TaggedStruct("Files", {}),
	Schema.TaggedStruct("File", { path: Schema.String }),
])
type Reading = typeof Reading.Type

/** The file shown: the one opened while the session still changed it, else the first. */
export const fileShown = (files: ReadonlyArray<File>, reading: Reading): File | undefined =>
	(reading._tag === "File" ? files.find((each) => each.path === reading.path) : undefined) ??
	files.at(0)

/** The file a key moves to from `path`: the next or the one before, the first or the last. None past an end. */
export const fileByKey = (
	files: ReadonlyArray<File>,
	path: string,
	key: string,
): File | undefined => {
	const at = files.findIndex((each) => each.path === path)
	switch (key) {
		case "ArrowDown": {
			return files.at(at + 1)
		}
		case "ArrowUp": {
			return at > 0 ? files.at(at - 1) : undefined
		}
		case "Home": {
			return files.at(0)
		}
		case "End": {
			return files.at(-1)
		}
		default: {
			return undefined
		}
	}
}

const Message = UiSchema.TaggedEnum({
	OpenedFile: { path: Schema.String },
	ClickedBack: {},
	PickedLayout: { layout: DiffLayout },
	ReadLayout: { layout: DiffLayout },
})

/** The page is narrow, below AppShell's NARROW (640px), as on a phone. */
const NARROW = "@container page (max-width: 639px)"

const ShownRow = Html.ref("CodeChanges.shown", "button")

const styles = stylex.create({
	// two columns do not fit a phone: the diff shows one, and there is nothing to choose
	layout: { display: { default: null, [NARROW]: "none" } },
	note: {
		margin: 0,
		paddingBlock: space.md,
		paddingInline: space.xl,
		color: color.muted,
		fontSize: font.sm,
	},
	panes: {
		flex: 1,
		minHeight: 0,
		display: "grid",
		gridTemplateColumns: {
			default: "minmax(220px, 300px) minmax(0, 1fr)",
			[NARROW]: "minmax(0, 1fr)",
		},
		borderBlockStartWidth: 1,
		borderBlockStartStyle: "solid",
		borderBlockStartColor: color.line,
	},
	// on a phone the files and the file take turns
	away: { display: { default: null, [NARROW]: "none" } },
	files: {
		minHeight: 0,
		overflowY: "auto",
		padding: space.md,
		borderInlineEndWidth: { default: 1, [NARROW]: 0 },
		borderInlineEndStyle: "solid",
		borderInlineEndColor: color.line,
	},
	list: {
		listStyle: "none",
		margin: 0,
		padding: 0,
		display: "flex",
		flexDirection: "column",
		gap: 2,
	},
	// two lines: the file's name and its size, then its folder and what became of it
	row: {
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) auto",
		columnGap: space.md,
		alignItems: "baseline",
		width: "100%",
		height: "auto",
		minHeight: 44,
		paddingBlock: space.sm,
		paddingInline: space.md,
		textAlign: "start",
		fontWeight: "inherit",
		borderRadius: corner.control,
	},
	// on a phone the list is alone: nothing beside it says which file this would be
	rowOn: {
		backgroundColor: {
			default: color.selected,
			[NARROW]: { default: "transparent", ":hover": color.hover },
		},
	},
	atEnd: { justifySelf: "end" },
	name: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.fg,
	},
	gone: { textDecorationLine: "line-through", color: color.muted },
	quiet: {
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.xs,
		color: color.muted,
	},
	file: {
		minHeight: 0,
		minWidth: 0,
		overflowY: "auto",
		padding: { default: space.xl, [NARROW]: space.lg },
		display: "flex",
		flexDirection: "column",
		gap: space.md,
	},
	// beside the files there is nothing to go back to
	back: { display: { default: "none", [NARROW]: "block" } },
	said: { margin: 0, fontSize: font.sm, color: color.muted },
	path: { fontFamily: family.mono, fontSize: font.sm, color: color.fg, overflowWrap: "anywhere" },
})

/** A path in two: its name, and the folder it is in ("" at the top). */
export const pathParts = (path: string) => {
	const at = path.lastIndexOf("/")
	return { folder: at === -1 ? "" : path.slice(0, at), name: path.slice(at + 1) }
}

export const CodeChangesPage = Html.component({
	name: "CodeChangesPage",
	reads: { locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({ reading: Reading, layout: DiffLayout }),
	message: Message,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		detail: { query: CodeGet, args: ({ props }) => ({ id: props.id }) },
		// what one on the agents' host changed: read again when the session itself moved on
		work: {
			query: HostWork,
			args: ({ props, queries }) =>
				Option.getOrUndefined(
					Option.flatMap(AsyncResult.value(queries.detail), ({ session }) =>
						session.machine === null
							? Option.some({ id: props.id, rests: session.updatedAt })
							: Option.none(),
					),
				),
		},
		// the file being read: asked of the host, or of the machine of the person whose session it is
		patch: {
			query: SessionPatch,
			args: ({ props, model, queries }) => {
				const detail = Option.getOrUndefined(AsyncResult.value(queries.detail))
				const me = Option.getOrUndefined(AsyncResult.value(queries.me))
				if (detail === undefined) {
					return undefined
				}
				const hosted = detail.session.machine === null
				const work = hosted ? Option.getOrNull(AsyncResult.value(queries.work)) : detail.work
				const file = fileShown(work?.files ?? [], model.reading)
				return file === undefined || (!hosted && detail.session.owner !== me?.email)
					? undefined
					: { id: props.id, path: file.path, hosted, changed: detail.session.updatedAt }
			},
		},
	},
}).make({
	init: () => ({ reading: { _tag: "Files" }, layout: FIRST_LAYOUT }),
	update: ($, message) =>
		Message.match(message, {
			// the caret goes with the file, so the arrows go on from it
			OpenedFile: ({ path }) =>
				$.evolve({ reading: { _tag: "File", path } }).run(
					HtmlCommand.focus(ShownRow, () => Component.noop),
				),
			ClickedBack: () => $.evolve({ reading: { _tag: "Files" } }),
			PickedLayout: ({ layout }) =>
				$.evolve({ layout }).run(KeepDiffLayout.make({ layout }).pipe(Command.asNoop)),
			ReadLayout: ({ layout }) => $.evolve({ layout }),
		}),
	head: ($) => {
		const title = Option.getOrUndefined(AsyncResult.value($.queries.detail))?.session.title ?? ""
		return [Head.title(title === "" ? "Changes" : `Changes: ${title}`)]
	},
	view: (h, model) => {
		const detail = Option.getOrUndefined(AsyncResult.value(h.queries.detail))
		const me = Option.getOrUndefined(AsyncResult.value(h.queries.me))
		const session = detail?.session
		const hosted = session !== undefined && session.machine === null
		const mine = session !== undefined && session.owner === me?.email
		const hostWork = Option.getOrNull(AsyncResult.value(h.queries.work))
		const work: WorkShown =
			session === undefined
				? { _tag: "none" }
				: workShown(hosted ? null : session.place, hosted ? hostWork : (detail?.work ?? null))
		const files = work._tag === "files" ? work.work.files : []
		const shown = fileShown(files, model.reading)
		const failed = readFailed(h.queries.detail) || (hosted && readFailed(h.queries.work))
		const reading =
			session === undefined || (hosted && AsyncResult.isInitial(h.queries.work)) ? !failed : false

		const row = (file: File) => {
			const { folder, name } = pathParts(file.path)
			const on = file.path === shown?.path
			const button = Button(h, {
				size: "sm",
				emphasis: "ghost",
				style: [styles.row, on && styles.rowOn],
			})
				.attrs({
					"aria-label": workFileWords(file),
					"aria-current": on ? "true" : undefined,
					title: file.path,
				})
				.on("click", Message.OpenedFile({ path: file.path }))
				.on(
					"keydown",
					({ key }) => {
						const to = fileByKey(files, file.path, key)
						return to === undefined ? undefined : Message.OpenedFile({ path: to.path })
					},
					{ preventDefault: true },
				)
				.children(
					h.span.attrs(sx(styles.name, file.kind === "removed" && styles.gone)).children(name),
					file.lines === null
						? h.span.attrs(sx(styles.quiet, styles.atEnd)).children("not counted")
						: h.span
								.attrs(sx(styles.atEnd))
								.children(
									WorkLines(h, { additions: file.lines.added, deletions: file.lines.removed }),
								),
					h.span.attrs(sx(styles.quiet)).children(folder),
					h.span.attrs(sx(styles.quiet, styles.atEnd)).children(workKindWords(file)),
				)
			return h.li.key(file.path).children(on ? button.ref(ShownRow) : button)
		}

		/** The file being read: its change, or why there is none to draw. */
		const fileRead = (file: File) => {
			// an answer for another file is the last one's, held until this one's is here
			const answer = Option.getOrUndefined(
				Option.filter(AsyncResult.value(h.queries.patch), ({ path }) => path === file.path),
			)
			const opened: Opened =
				answer !== undefined
					? openedOf(file.path, answer.patch)
					: readFailed(h.queries.patch)
						? {
								_tag: "Failed",
								path: file.path,
								why: Option.getOrElse(
									AsyncResult.error(h.queries.patch),
									() => "It could not be read. Try again in a moment.",
								),
							}
						: { _tag: "Loading", path: file.path }
			return opened._tag === "Shown"
				? Diff(h, {
						key: `change:${file.path}`,
						props: {
							id: `${h.props.id}:${file.path}`,
							agentId: `code-change:${h.props.id}`,
							before: opened.before,
							after: opened.after,
							title: file.path,
							layout: model.layout,
						},
					})
				: h.div.children(
						h.span.attrs(sx(styles.path)).children(file.path),
						h.p
							.attrs({ role: opened._tag === "Failed" ? "alert" : "status", ...sx(styles.said) })
							.children(openedWords(opened, hosted)),
					)
		}

		const total = work._tag === "files" ? workTotal(work.work) : { additions: 0, deletions: 0 }
		return Page(
			h,
			{
				contained: true,
				trail: [
					{ label: "Code", href: codeHref() },
					{ label: session?.title ?? "Session", href: codeSessionHref(h.props.id) },
					{ label: "Changes" },
				],
				actions: SegmentedControl(h, {
					key: "layout",
					label: "Layout",
					size: "sm",
					style: styles.layout,
					value: model.layout,
					options: DIFF_LAYOUTS,
					onChange: (value) => Message.PickedLayout({ layout: layoutNamed(value) }),
				}),
			},
			h.p
				.attrs(sx(styles.note))
				.onMount(ReadDiffLayout().pipe(Mount.map((layout) => Message.ReadLayout({ layout }))))
				.children(
					work._tag === "files" && [
						`${workCount(work.work)} ${workCount(work.work) === 1 ? "file" : "files"} `,
						WorkLines(h, total),
						" ",
						hosted ? hostedWorkNote(work.work) : workNote(work, mine),
					],
					work._tag === "unread" && workNote(work, mine),
					reading && "Reading what it changed…",
				),
			failed
				? NotLoaded(h, { key: "not-loaded", props: { what: "its changes", page: true } })
				: shown === undefined
					? !reading &&
						work._tag === "none" &&
						EmptyState(h, {
							title: "No changes yet",
							placement: "page",
							hint: "What its agent changes shows here once its turn ends.",
							actions: ButtonLink(h, codeSessionHref(h.props.id), { size: "sm" }).children(
								"Back to the session",
							),
						})
					: h.div.attrs(sx(styles.panes)).children(
							h.nav
								.attrs({
									"aria-label": "Files this session changed",
									...sx(styles.files, model.reading._tag === "File" && styles.away),
								})
								.children(h.ul.attrs(sx(styles.list)).children(files.map(row))),
							h.section
								.attrs({
									"aria-label": `The change to ${shown.path}`,
									...sx(styles.file, model.reading._tag === "Files" && styles.away),
								})
								.children(
									h.div
										.attrs(sx(styles.back))
										.children(
											Button(h, { size: "sm", emphasis: "ghost" })
												.on("click", Message.ClickedBack())
												.children("Back to the files"),
										),
									hosted || mine
										? fileRead(shown)
										: h.p.attrs(sx(styles.said)).children(workNote(work, false)),
								),
						),
		)
	},
})
