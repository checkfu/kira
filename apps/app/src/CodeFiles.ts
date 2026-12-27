import { FILE_READ_MOST, OLDER_HOST } from "@kira/board/MachineWords"
import type { FileRead, FolderEntry } from "@kira/board/MachineWords"
import { Option, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Command, UiSchema } from "effect/ui"
import { changeable, FileEditor, FileText } from "./CodeFileEditor.ts"
import type { CodeRefused } from "@kira/wire/CodeApi"
import type { HttpApiClientError } from "effect/http-api"
import { refusalWords } from "./CodeClient.ts"
import { FileOf, FolderOf, FoundIn, HostOffers, SavedKind } from "./SavedFiles.ts"
import { bytesWords } from "./SizeWords.ts"
import { parentOf } from "./CodeNames.ts"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "./ui/uicontext/components/Button.ts"
import { CodeText } from "./ui/uicontext/components/CodeText.ts"
import { coloured, languageOfPath } from "./ui/uicontext/components/domain/Syntax.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { plural } from "./Plural.ts"
import { stillOpen } from "./StillOpen.ts"

// The files of a session: a folder at a time, one file to read, and a search. On the agents' host they
// are as it last saved them, after each command, so a sleeping session reads without waking; on a
// machine they are read there as they are now, for its person alone. A file whose name looks like a
// secret is never listed or read: it is left out before it gets here, and the panel says how many.

/** What the panel says under its name: where the files are from, and what it leaves out. */
const FILES_NOTE =
	"As of its last save: the agent service saves a session's files after each command, so this reads without waking it. Files whose names look like secrets are not shown."

/** The same of a bot's conversation. */
const BOT_FILES_NOTE =
	"As of its last save: the agent service saves this conversation's files after each command, so reading them doesn't wake the bot. Files whose names look like secrets are not shown."

/** The same of a session on a machine, for its person. */
const MACHINE_FILES_NOTE =
	"As they are on your machine now. kira passes them to this page and keeps none of them. Files whose names look like secrets are not shown."

/** What is said to anyone else. */
export const NOT_YOUR_MACHINE =
	"Only its person reads the files here: they are on their machine, and kira keeps no copy."

const NOTES: Readonly<Record<SavedKind, string>> = {
	code: FILES_NOTE,
	bot: BOT_FILES_NOTE,
	machine: MACHINE_FILES_NOTE,
}
/** What is said of a folder that is not there, at the top and below it. */
const NO_FOLDER: Readonly<Record<SavedKind, { readonly top: string; readonly below: string }>> = {
	code: {
		top: "Nothing is saved yet: its agent has not run a command.",
		below: "Nothing is saved here.",
	},
	bot: {
		top: "Nothing is saved yet: the bot has not run a command in this conversation.",
		below: "Nothing is saved here.",
	},
	machine: { top: "Its folder is gone.", below: "This folder is not there now." },
}

/** What is said under a search that did not read everything. */
const stoppedWords = (kind: SavedKind): string =>
	`The search stopped before it read every file. ${
		kind === "machine"
			? "Search for something longer to see fewer lines."
			: "Search in a folder to read the rest."
	}`

/** What is said in place of a file's text when there is none to draw. */
const fileWords = (read: Exclude<FileRead, { readonly _tag: "Text" }>, kind: SavedKind): string => {
	switch (read._tag) {
		case "Binary": {
			return `It is not text (${bytesWords(read.size)}), so there is nothing to show.`
		}
		case "TooLarge": {
			return `It is larger than ${bytesWords(read.most ?? FILE_READ_MOST)}, so it is not shown here. Ask its agent for the part you need.`
		}
		case "Hidden": {
			return "Its name says it holds a secret, so kira never reads it."
		}
		case "Gone": {
			return kind === "machine"
				? "It is not there now, or it is not a file."
				: "It is not in the last save: it was removed, or never saved."
		}
	}
}

const OLD_CONNECTOR = "Update the connector on your machine to change files here."
const TWO_LINE_ENDS =
	"Its lines end in more than one way, so changing it here would change every line. Open it on your machine."

const unread = <M>(
	h: Html.H<M>,
	what: string,
	read: AsyncResult.AsyncResult<unknown, CodeRefused | HttpApiClientError.HttpApiClientError>,
	retry: M,
) =>
	h.div.children(
		InlineNotice(h, {
			tone: "danger",
			text: [
				`Couldn't read ${what} just now.`,
				...Option.toArray(Option.map(AsyncResult.error(read), refusalWords)),
			].join(" "),
		}),
		Button(h, { size: "sm" })
			.attrs({ type: "button", ...(read.waiting ? { disabled: "" } : {}) })
			.on("click", retry)
			.children("Try again"),
	)

const styles = stylex.create({
	panel: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	head: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: space.md },
	title: { margin: 0, fontSize: font.base, fontWeight: 600 },
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	search: { display: "flex", gap: space.sm, alignItems: "center" },
	// takes no room in its row while there is nothing to offer
	offered: { display: "contents" },
	grow: { flex: 1, minWidth: 0 },
	list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column" },
	row: {
		display: "flex",
		alignItems: "baseline",
		gap: space.md,
		minWidth: 0,
		justifyContent: "flex-start",
		height: "auto",
		minHeight: 0,
		paddingBlock: space.xs,
		textAlign: "start",
		whiteSpace: "normal",
		fontWeight: "inherit",
		width: "100%",
	},
	name: {
		flex: "1 1 auto",
		minWidth: 0,
		fontFamily: family.mono,
		fontSize: font.sm,
		overflowWrap: "anywhere",
	},
	folder: { fontWeight: 500 },
	picked: { fontWeight: 600 },
	size: { flexShrink: 0, fontSize: font.xs, color: color.muted },
	mark: { flexShrink: 0, width: 12, color: color.muted, fontSize: font.xs },
	text: {
		margin: 0,
		padding: space.md,
		overflow: "auto",
		fontFamily: family.mono,
		fontSize: font.sm,
		lineHeight: 1.5,
		whiteSpace: "pre",
		tabSize: 2,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		maxHeight: "60vh",
	},
	hit: { display: "flex", flexDirection: "column", gap: 2, alignItems: "flex-start" },
	hitText: {
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.muted,
		overflowWrap: "anywhere",
	},
})

/** What a page of a folder tells the panel. */
const FilesEvents = UiSchema.TaggedEnum({
	OpenedFolder: { path: Schema.String },
	OpenedFile: { path: Schema.String },
	/** the next page of the folder was asked for: the panel adds it below */
	ShowedMore: { cursor: Schema.String },
})
type FilesEvents = typeof FilesEvents.Type

const Source = Schema.Struct({
	kind: SavedKind,
	session: Schema.String,
	rests: Schema.optional(Schema.Int),
})
const readFrom = ({ kind, session, rests }: typeof Source.Type) => ({ kind, id: session, rests })

const retryFolderPage = AppCommand.make("RetryFolderPage", { args: FolderOf.args }, (args) =>
	FolderOf.invalidate(args),
)
const readFolderPage = (
	props: typeof Source.Type & Pick<typeof FolderOf.args.Type, "path" | "page">,
) => ({ ...readFrom(props), path: props.path, page: props.page })

const FolderPageMessage = UiSchema.TaggedEnum({ Retry: {}, Pressed: { event: FilesEvents } })

const entryWords = (entry: FolderEntry): string =>
	entry.kind === "folder"
		? `${entry.name}, folder`
		: entry.size === null
			? entry.name
			: `${entry.name}, ${bytesWords(entry.size)}`

/** One page of one folder: its entries, which open or read, and Show more where another page follows. */
const FolderPage = Html.component({
	name: "FolderPage",
	props: Schema.Struct({
		...Source.fields,
		path: Schema.String,
		page: Schema.NullOr(Schema.String),
		/** the pages of this folder already shown, by their cursors */
		shown: Schema.Array(Schema.String),
		picked: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({}),
	message: FolderPageMessage,
	events: FilesEvents,
	queries: {
		folder: {
			query: FolderOf,
			args: ({ props }) => readFolderPage(props),
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		FolderPageMessage.match(message, {
			Retry: () =>
				$.set($.model).run(retryFolderPage.make(readFolderPage($.props)).pipe(Command.asNoop)),
			Pressed: ({ event }) => $.set($.model).emit(event),
		}),
	view: (h) => {
		const read = Option.getOrUndefined(stillOpen(h.queries.folder))
		if (read === undefined) {
			return AsyncResult.isFailure(h.queries.folder)
				? unread(h, "this folder", h.queries.folder, FolderPageMessage.Retry())
				: SkeletonList(h, { label: "Loading the files", shape: "rows", count: 3 })
		}
		if (!read.saved) {
			return h.p
				.attrs(sx(styles.note))
				.children(
					h.props.path === "/" ? NO_FOLDER[h.props.kind].top : NO_FOLDER[h.props.kind].below,
				)
		}
		return h.div.children(
			read.entries.length === 0 &&
				read.hidden === 0 &&
				h.p
					.attrs(sx(styles.note))
					.children(h.props.path === "/" ? "No files yet." : "This folder is empty."),
			h.ul.attrs({ "aria-label": h.props.path, ...sx(styles.list) }).children(
				read.entries.map((entry) =>
					h.li.key(entry.path).children(
						Button(h, {
							size: "sm",
							emphasis: "ghost",
							style: [
								styles.row,
								entry.kind === "folder" && styles.folder,
								entry.path === h.props.picked && styles.picked,
							],
						})
							.attrs({
								"aria-label": entryWords(entry),
								...(entry.path === h.props.picked ? { "aria-current": "true" } : {}),
							})
							.on(
								"click",
								FolderPageMessage.Pressed({
									event:
										entry.kind === "folder"
											? FilesEvents.OpenedFolder({ path: entry.path })
											: FilesEvents.OpenedFile({ path: entry.path }),
								}),
							)
							.children(
								h.span
									.attrs({ "aria-hidden": "true", ...sx(styles.mark) })
									.children(entry.kind === "folder" ? "▸" : ""),
								h.span.attrs(sx(styles.name)).children(entry.name),
								entry.size !== null &&
									h.span.attrs(sx(styles.size)).children(bytesWords(entry.size)),
							),
					),
				),
			),
			read.hidden > 0 &&
				h.p
					.attrs(sx(styles.note))
					.children(
						`${plural(read.hidden, "file is", "files are")} not shown: ${read.hidden === 1 ? "its name looks" : "their names look"} like a secret.`,
					),
			read.next !== null &&
				!h.props.shown.includes(read.next) &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.on(
						"click",
						FolderPageMessage.Pressed({ event: FilesEvents.ShowedMore({ cursor: read.next }) }),
					)
					.children("Show more"),
		)
	},
})

const retryFileView = AppCommand.make("RetryFileView", { args: FileOf.args }, (args) =>
	FileOf.invalidate(args),
)
const readFileView = (props: typeof Source.Type & Pick<typeof FileOf.args.Type, "path">) => ({
	...readFrom(props),
	path: props.path,
})

const FileViewMessage = UiSchema.TaggedEnum({ Retry: {}, ClickedEdit: { file: FileText } })
/** What a file read tells the panel: its person wants to change this version of it. */
const FileViewEvents = UiSchema.TaggedEnum({ Edited: { file: FileText } })

/** One file read from the last save: its text, or the words for why there is none. */
const FileView = Html.component({
	name: "FileView",
	props: Schema.Struct({
		...Source.fields,
		path: Schema.String,
		/** its person may change it from here */
		edits: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: FileViewMessage,
	events: FileViewEvents,
	queries: {
		file: {
			query: FileOf,
			args: ({ props }) => readFileView(props),
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		FileViewMessage.match(message, {
			Retry: () =>
				$.set($.model).run(retryFileView.make(readFileView($.props)).pipe(Command.asNoop)),
			ClickedEdit: ({ file }) => $.emit(FileViewEvents.Edited({ file })),
		}),
	view: (h) => {
		const read = Option.getOrUndefined(stillOpen(h.queries.file))
		if (read === undefined) {
			return AsyncResult.isFailure(h.queries.file)
				? unread(h, "this file", h.queries.file, FileViewMessage.Retry())
				: SkeletonList(h, { label: "Reading the file", count: 5 })
		}
		if (read._tag !== "Text") {
			return h.p.attrs(sx(styles.note)).children(fileWords(read, h.props.kind))
		}
		const language = languageOfPath(h.props.path)
		const file = h.props.edits ? changeable(read) : null
		return h.div.attrs(sx(styles.panel)).children(
			h.pre
				.attrs({
					tabindex: "0",
					"aria-label": `The text of ${read.path}`,
					...sx(styles.text),
				})
				.children(
					...CodeText(h, read.text, language === null ? [] : coloured(read.text, language).tokens),
				),
			h.props.edits &&
				(file === null
					? h.p
							.attrs(sx(styles.note))
							.children(read.version === undefined ? OLD_CONNECTOR : TWO_LINE_ENDS)
					: h.div.children(
							Button(h, { size: "sm" })
								.on("click", FileViewMessage.ClickedEdit({ file }))
								.children("Edit"),
						)),
		)
	},
})

const retrySearchResults = AppCommand.make("RetrySearchResults", { args: FoundIn.args }, (args) =>
	FoundIn.invalidate(args),
)
const readSearchResults = (
	props: typeof Source.Type & Pick<typeof FoundIn.args.Type, "query">,
) => ({ ...readFrom(props), query: props.query })

const SearchResultsMessage = UiSchema.TaggedEnum({ Retry: {}, Pressed: { path: Schema.String } })
/** What a search's results tell the panel: which file was pressed. */
const SearchEvents = UiSchema.TaggedEnum({ Opened: { path: Schema.String } })

/** The lines of the saved files that hold the text asked for: each opens its file. */
const SearchResults = Html.component({
	name: "SearchResults",
	props: Schema.Struct({ ...Source.fields, query: Schema.String }),
	model: Schema.Struct({}),
	message: SearchResultsMessage,
	events: SearchEvents,
	queries: {
		found: {
			query: FoundIn,
			args: ({ props }) => readSearchResults(props),
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		SearchResultsMessage.match(message, {
			Retry: () =>
				$.set($.model).run(
					retrySearchResults.make(readSearchResults($.props)).pipe(Command.asNoop),
				),
			Pressed: ({ path }) => $.set($.model).emit(SearchEvents.Opened({ path })),
		}),
	view: (h) => {
		const found = Option.getOrUndefined(stillOpen(h.queries.found))
		if (found === undefined) {
			return AsyncResult.isFailure(h.queries.found)
				? unread(h, "the files to search them", h.queries.found, SearchResultsMessage.Retry())
				: SkeletonList(h, { label: "Searching the files", count: 3 })
		}
		return found.matches.length === 0
			? EmptyState(h, {
					title: "No lines like that",
					hint: found.truncated
						? stoppedWords(h.props.kind)
						: h.props.kind === "machine"
							? "Search is exact, and reads the text files git does not ignore."
							: "Search is exact, and reads the saved text files.",
					density: "compact",
				})
			: h.div.children(
					h.ul.attrs({ "aria-label": `Lines with ${h.props.query}`, ...sx(styles.list) }).children(
						found.matches.map((match) =>
							h.li.key(`${match.path}:${match.line}`).children(
								Button(h, { size: "sm", emphasis: "ghost", style: [styles.row, styles.hit] })
									.attrs({ "aria-label": `${match.path}, line ${match.line}: ${match.text}` })
									.on("click", SearchResultsMessage.Pressed({ path: match.path }))
									.children(
										h.span.attrs(sx(styles.name)).children(`${match.path}:${match.line}`),
										h.span.attrs(sx(styles.hitText)).children(match.text),
									),
							),
						),
					),
					found.truncated && h.p.attrs(sx(styles.note)).children(stoppedWords(h.props.kind)),
				)
	},
})

/** What the panel's parts are asked: where it is, which pages are shown, what is read, what is searched. */
const PanelMessage = UiSchema.TaggedEnum({
	OpenedFolder: { path: Schema.String },
	OpenedFile: { path: Schema.String },
	ShowedMore: { cursor: Schema.String },
	ClickedBack: {},
	ClickedEdit: { file: FileText },
	ClosedEditor: {},
	TypedQuery: { query: Schema.String },
	SubmittedSearch: {},
	ClearedSearch: {},
})

/**
 * The Files panel of a session: one folder at a time with its path above it, a
 * file read in place of the list with a way back, and a search over the saved text files.
 */
export const FilesPanel = Html.component({
	name: "FilesPanel",
	props: Schema.Struct({
		...Source.fields,
		/** its person may change a file from here; nobody may when left out */
		edits: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({
		/** the folder shown */
		path: Schema.String,
		/** the cursors of the pages of it shown after the first */
		pages: Schema.Array(Schema.String),
		/** the file read, when one is */
		file: Schema.NullOr(Schema.String),
		/** that file being changed, from the text it had */
		editing: Schema.NullOr(FileText),
		query: Schema.String,
		/** the text searched for, once it was asked */
		searched: Schema.NullOr(Schema.String),
	}),
	message: PanelMessage,
	// a file is too long for the page's history; words typed in it are kept by its editor
	restore: (model) => ({ ...model, editing: null }),
	queries: {
		// its top folder, which the first page reads too: whether this agent service has these reads
		top: {
			query: FolderOf,
			args: ({ props }) => ({ ...readFrom(props), path: "/", page: null }),
		},
	},
}).make({
	init: () => ({ path: "/", pages: [], file: null, editing: null, query: "", searched: null }),
	update: ($, message) =>
		PanelMessage.match(message, {
			OpenedFolder: ({ path }) =>
				$.set({ ...$.model, path, pages: [], file: null, searched: null }),
			OpenedFile: ({ path }) => $.evolve({ file: path, searched: null }),
			ShowedMore: ({ cursor }) =>
				$.model.pages.includes(cursor)
					? $.model
					: $.evolve({ pages: (pages) => [...pages, cursor] }),
			// back from a file to its folder, from a folder to the one above it
			ClickedBack: () =>
				$.model.file !== null
					? $.evolve({ file: null })
					: $.evolve({ path: parentOf($.model.path), pages: [] }),
			ClickedEdit: ({ file }) => $.evolve({ editing: file }),
			ClosedEditor: () => $.evolve({ editing: null }),
			TypedQuery: ({ query }) => $.evolve({ query }),
			SubmittedSearch: () =>
				$.model.query.trim() === ""
					? $.model
					: $.evolve({ searched: $.model.query.trim(), file: null }),
			ClearedSearch: () => $.evolve({ query: "", searched: null }),
		}),
	view: (h, model) => {
		const { kind, session } = h.props
		const source = { kind, session, rests: h.props.rests }
		const refused = Option.map(AsyncResult.error(h.queries.top), refusalWords)
		const unreadable =
			Option.isSome(refused) && (kind === "machine" || refused.value === OLDER_HOST)
		const here = model.file !== null ? model.file : model.path
		const page = (cursor: string | null) =>
			FolderPage(h, {
				key: `page:${model.path}:${cursor ?? "first"}`,
				props: {
					...source,
					path: model.path,
					page: cursor,
					shown: model.pages,
					picked: model.file,
				},
				onEmit: (event) =>
					event._tag === "OpenedFolder"
						? PanelMessage.OpenedFolder({ path: event.path })
						: event._tag === "OpenedFile"
							? PanelMessage.OpenedFile({ path: event.path })
							: PanelMessage.ShowedMore({ cursor: event.cursor }),
			})
		return h.section.attrs({ "aria-label": "Files", ...sx(styles.panel) }).children(
			h.p.attrs(sx(styles.note)).children(NOTES[kind]),
			// an older agent service, or a machine that can't be read now, can't search either
			!unreadable &&
				model.editing === null &&
				h.form
					.attrs({ role: "search", "aria-label": "Search the files", ...sx(styles.search) })
					.on("submit", PanelMessage.SubmittedSearch(), { preventDefault: true })
					.children(
						Input(h, { size: "sm", style: styles.grow })
							.attrs({
								type: "search",
								"aria-label": "Search for text in the files",
								placeholder: "Search the files",
								autocomplete: "off",
								spellcheck: "false",
							})
							.value(model.query)
							.on("input", ({ value }) => PanelMessage.TypedQuery({ query: value })),
						Button(h, { size: "sm" }).attrs({ type: "submit" }).children("Search"),
						model.searched !== null &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ type: "button" })
								.on("click", PanelMessage.ClearedSearch())
								.children("Clear"),
					),
			model.searched !== null
				? SearchResults(h, {
						key: `found:${model.searched}`,
						props: { ...source, query: model.searched },
						onEmit: ({ path }) => PanelMessage.OpenedFile({ path }),
					})
				: h.div.attrs(sx(styles.panel)).children(
						h.div.attrs(sx(styles.head)).children(
							h.h3.attrs(sx(styles.title)).children(here),
							model.editing === null &&
								(model.file !== null || model.path !== "/") &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", PanelMessage.ClickedBack())
									.children(model.file !== null ? "Back to the folder" : "Up one folder"),
						),
						model.file !== null
							? model.editing === null
								? FileView(h, {
										key: `file:${model.file}`,
										props: { ...source, path: model.file, edits: h.props.edits === true },
										onEmit: { Edited: ({ file }) => PanelMessage.ClickedEdit({ file }) },
									})
								: FileEditor(h, {
										key: `edit:${model.file}`,
										props: { session, path: model.file, opened: model.editing },
										onEmit: { Closed: () => PanelMessage.ClosedEditor() },
									})
							: [page(null), ...model.pages.map((cursor) => page(cursor))],
					),
		)
	},
})

const ButtonMessage = UiSchema.TaggedEnum({ Pressed: {} })

/**
 * Opens the Files panel, or closes it: there only where the agents' host can show what was saved.
 * An older host can't, and a panel that could only say so is not offered.
 */
export const FilesButton = Html.component({
	name: "FilesButton",
	props: Schema.Struct({ open: Schema.Boolean }),
	model: Schema.Struct({}),
	message: ButtonMessage,
	events: ButtonMessage,
	queries: { offers: { query: HostOffers, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($, message) => $.emit(message),
	view: (h) =>
		h.span.attrs(sx(styles.offered)).children(
			Option.getOrUndefined(stillOpen(h.queries.offers))?.savedFiles === true &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ "aria-pressed": h.props.open ? "true" : "false" })
					.on("click", ButtonMessage.Pressed())
					.children("Files"),
		),
})
