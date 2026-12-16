import { FILE_READ_MOST, OLDER_HOST } from "@kira/board/MachineWords"
import type { FileRead, FolderEntry } from "@kira/board/MachineWords"
import { Effect, Layer, Option, Schema } from "effect"
import { Query, UiHttpApi, UiSchema } from "effect/ui"
import { CodeApi } from "@kira/wire/CodeApi"
import type { CodeRefused } from "@kira/wire/CodeApi"
import { HttpApiClientError } from "effect/http-api"
import { BotClient } from "./BotClient.ts"
import { CodeClient, refusalWords } from "./CodeClient.ts"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Button } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { plural } from "./Plural.ts"

// The files of a session on the agents' host, as the host last saved them: a folder at a time, one
// file to read, and a search. What is saved follows each command, so a sleeping session reads
// without waking. A file whose name looks like a secret is never listed or read: the server leaves
// it out, and the panel says how many.

/** Whose saved files: a coding session's, or a person's conversation with a bot. */
export const SavedKind = Schema.Literals(["code", "bot"])
export type SavedKind = typeof SavedKind.Type

/**
 * What the agents' host can answer, as its release says: a page offers Files only where they can be
 * read. Not known yet, or not answered, is not offered; asked again now and then, so they appear by
 * themselves once the host is upgraded.
 */
export class HostOffers extends UiHttpApi.QueryService<HostOffers>()("kira/HostOffers", {
	api: CodeApi,
	client: CodeClient,
	group: "host",
	endpoint: "offers",
	staleTime: "5 minutes",
}) {}

// Both kinds are read through the contract of the server that answers for them: a session's files
// through `CodeApi`, a bot's conversation's through `BotApi`, which declare the same answers.
const folderSchemas = UiHttpApi.schemas({ api: CodeApi, group: "saved", endpoint: "folder" })
const fileSchemas = UiHttpApi.schemas({ api: CodeApi, group: "saved", endpoint: "file" })
const searchSchemas = UiHttpApi.schemas({ api: CodeApi, group: "saved", endpoint: "search" })

/** One page of a folder of a session's saved files. */
export class FolderOf extends Query.Service<FolderOf>()("kira/FolderOf", {
	args: {
		kind: SavedKind,
		id: Schema.String,
		path: Schema.String,
		page: Schema.NullOr(Schema.String),
	},
	success: folderSchemas.success,
	error: folderSchemas.error,
	// what is saved changes when a command ends: a short while is fresh enough to browse
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const code = yield* CodeClient
			const bot = yield* BotClient
			return ({ kind, id, path, page }) => {
				const asked = { params: { id }, query: page === null ? { path } : { path, page } }
				return HttpApiClientError.wrap(
					kind === "code" ? code.saved.folder(asked) : bot.saved.folder(asked),
				)
			}
		}),
	)
}

/** One file of a session's saved files, to read. */
export class FileOf extends Query.Service<FileOf>()("kira/FileOf", {
	args: { kind: SavedKind, id: Schema.String, path: Schema.String },
	success: fileSchemas.success,
	error: fileSchemas.error,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const code = yield* CodeClient
			const bot = yield* BotClient
			return ({ kind, id, path }) => {
				const asked = { params: { id }, query: { path } }
				return HttpApiClientError.wrap(
					kind === "code" ? code.saved.file(asked) : bot.saved.file(asked),
				)
			}
		}),
	)
}

/** The lines of a session's saved files that hold some text. */
export class FoundIn extends Query.Service<FoundIn>()("kira/FoundIn", {
	args: { kind: SavedKind, id: Schema.String, query: Schema.String },
	success: searchSchemas.success,
	error: searchSchemas.error,
	staleTime: "30 seconds",
}) {
	static readonly layer = this.toLayer(
		Effect.gen(function* () {
			const code = yield* CodeClient
			const bot = yield* BotClient
			return ({ kind, id, query }) => {
				const asked = { params: { id }, query: { query } }
				return HttpApiClientError.wrap(
					kind === "code" ? code.saved.search(asked) : bot.saved.search(asked),
				)
			}
		}),
	)
}

/** What the panel says under its name: where the files are from, and what it leaves out. */
export const FILES_NOTE =
	"As of its last save: the agent service saves a session's files after each command, so this reads without waking it. Files whose names look like secrets are not shown."

/** The same of a bot's conversation. */
export const BOT_FILES_NOTE =
	"As of its last save: the agent service saves this conversation's files after each command, so reading them doesn't wake the bot. Files whose names look like secrets are not shown."

/** What is said in place of a file's text when there is none to draw. */
export const fileWords = (read: Exclude<FileRead, { readonly _tag: "Text" }>): string => {
	switch (read._tag) {
		case "Binary": {
			return `It is not text (${bytesWords(read.size)}), so there is nothing to show.`
		}
		case "TooLarge": {
			return `It is larger than ${bytesWords(FILE_READ_MOST)}, so it is not shown here. Ask its agent for the part you need.`
		}
		case "Hidden": {
			return "Its name says it holds a secret, so Kira never reads it."
		}
		case "Gone": {
			return "It is not in the last save: it was removed, or never saved."
		}
	}
}

/** Why a read of the saved files failed: what could not be read, then the server's words for it. */
const unread = (
	what: string,
	read: AsyncResult.AsyncResult<unknown, CodeRefused | HttpApiClientError.HttpApiClientError>,
): string =>
	[
		`Couldn't read ${what} just now.`,
		...Option.toArray(Option.map(AsyncResult.error(read), refusalWords)),
	].join(" ")

/** A size in words: "40 B", "3 KB", "1 MB", "1.2 GB". */
export const bytesWords = (bytes: number): string =>
	bytes < 1024
		? `${bytes} B`
		: bytes < 1024 * 1024
			? `${Math.round(bytes / 1024)} KB`
			: bytes < 1024 ** 3
				? `${Math.round(bytes / 1024 ** 2)} MB`
				: `${(bytes / 1024 ** 3).toFixed(1)} GB`

/** The place of a path's parent folder: "/src/a.ts" is "/src", "/a.ts" is "/". */
export const parentOf = (path: string): string => {
	const cut = path.lastIndexOf("/")
	return cut <= 0 ? "/" : path.slice(0, cut)
}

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
export const FilesEvents = UiSchema.TaggedEnum({
	OpenedFolder: { path: Schema.String },
	OpenedFile: { path: Schema.String },
	/** the next page of the folder was asked for: the panel adds it below */
	ShowedMore: { cursor: Schema.String },
})
export type FilesEvents = typeof FilesEvents.Type

const FolderPageMessage = UiSchema.TaggedEnum({
	Pressed: { event: FilesEvents },
})

const entryWords = (entry: FolderEntry): string =>
	entry.kind === "folder"
		? `${entry.name}, folder`
		: entry.size === null
			? entry.name
			: `${entry.name}, ${bytesWords(entry.size)}`

/** One page of one folder: its entries, which open or read, and Show more where another page follows. */
export const FolderPage = Html.component({
	name: "FolderPage",
	props: Schema.Struct({
		kind: SavedKind,
		session: Schema.String,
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
			args: ({ props }) => ({
				kind: props.kind,
				id: props.session,
				path: props.path,
				page: props.page,
			}),
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		FolderPageMessage.match(message, {
			Pressed: ({ event }) => $.set($.model).emit(event),
		}),
	view: (h) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.folder))
		if (read === undefined) {
			return AsyncResult.isFailure(h.queries.folder)
				? InlineNotice(h, { tone: "danger", text: unread("this folder", h.queries.folder) })
				: SkeletonList(h, { label: "Loading the files", shape: "rows", count: 3 })
		}
		if (!read.saved) {
			return h.p
				.attrs(sx(styles.note))
				.children(
					h.props.path === "/"
						? h.props.kind === "bot"
							? "Nothing is saved yet: the bot has not run a command in this conversation."
							: "Nothing is saved yet: its agent has not run a command."
						: "Nothing is saved here.",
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

/** One file read from the last save: its text, or the words for why there is none. */
export const FileView = Html.component({
	name: "FileView",
	props: Schema.Struct({ kind: SavedKind, session: Schema.String, path: Schema.String }),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		file: {
			query: FileOf,
			args: ({ props }) => ({ kind: props.kind, id: props.session, path: props.path }),
		},
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const read = Option.getOrUndefined(AsyncResult.value(h.queries.file))
		if (read === undefined) {
			return AsyncResult.isFailure(h.queries.file)
				? InlineNotice(h, { tone: "danger", text: unread("this file", h.queries.file) })
				: SkeletonList(h, { label: "Reading the file", count: 5 })
		}
		return read._tag === "Text"
			? h.pre
					.attrs({
						tabindex: "0",
						"aria-label": `The text of ${read.path}`,
						...sx(styles.text),
					})
					.children(read.text)
			: h.p.attrs(sx(styles.note)).children(fileWords(read))
	},
})

const SearchResultsMessage = UiSchema.TaggedEnum({ Pressed: { path: Schema.String } })
/** What a search's results tell the panel: which file was pressed. */
const SearchEvents = UiSchema.TaggedEnum({ Opened: { path: Schema.String } })

/** The lines of the saved files that hold the text asked for: each opens its file. */
export const SearchResults = Html.component({
	name: "SearchResults",
	props: Schema.Struct({ kind: SavedKind, session: Schema.String, query: Schema.String }),
	model: Schema.Struct({}),
	message: SearchResultsMessage,
	events: SearchEvents,
	queries: {
		found: {
			query: FoundIn,
			args: ({ props }) => ({ kind: props.kind, id: props.session, query: props.query }),
		},
	},
}).make({
	init: () => ({}),
	update: ($, message) =>
		SearchResultsMessage.match(message, {
			Pressed: ({ path }) => $.set($.model).emit(SearchEvents.Opened({ path })),
		}),
	view: (h) => {
		const found = Option.getOrUndefined(AsyncResult.value(h.queries.found))
		if (found === undefined) {
			return AsyncResult.isFailure(h.queries.found)
				? InlineNotice(h, {
						tone: "danger",
						text: unread("the files to search them", h.queries.found),
					})
				: SkeletonList(h, { label: "Searching the files", count: 3 })
		}
		return found.matches.length === 0
			? EmptyState(h, {
					title: "No lines like that",
					hint: found.truncated
						? "The search stopped before it read every file. Search in a folder to read the rest."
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
					found.truncated &&
						h.p
							.attrs(sx(styles.note))
							.children(
								"The search stopped before it read every file. Search in a folder to read the rest.",
							),
				)
	},
})

/** What the panel's parts are asked: where it is, which pages are shown, what is read, what is searched. */
const PanelMessage = UiSchema.TaggedEnum({
	OpenedFolder: { path: Schema.String },
	OpenedFile: { path: Schema.String },
	ShowedMore: { cursor: Schema.String },
	ClickedBack: {},
	TypedQuery: { query: Schema.String },
	SubmittedSearch: {},
	ClearedSearch: {},
})

/**
 * The Files panel of a session on the agents' host: one folder at a time with its path above it, a
 * file read in place of the list with a way back, and a search over the saved text files.
 */
export const FilesPanel = Html.component({
	name: "FilesPanel",
	props: Schema.Struct({ kind: SavedKind, session: Schema.String }),
	model: Schema.Struct({
		/** the folder shown */
		path: Schema.String,
		/** the cursors of the pages of it shown after the first */
		pages: Schema.Array(Schema.String),
		/** the file read, when one is */
		file: Schema.NullOr(Schema.String),
		query: Schema.String,
		/** the text searched for, once it was asked */
		searched: Schema.NullOr(Schema.String),
	}),
	message: PanelMessage,
	queries: {
		// its top folder, which the first page reads too: whether this agent service has these reads
		top: {
			query: FolderOf,
			args: ({ props }) => ({ kind: props.kind, id: props.session, path: "/", page: null }),
		},
	},
}).make({
	init: () => ({ path: "/", pages: [], file: null, query: "", searched: null }),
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
			TypedQuery: ({ query }) => $.evolve({ query }),
			SubmittedSearch: () =>
				$.model.query.trim() === ""
					? $.model
					: $.evolve({ searched: $.model.query.trim(), file: null }),
			ClearedSearch: () => $.evolve({ query: "", searched: null }),
		}),
	view: (h, model) => {
		const { kind, session } = h.props
		const here = model.file !== null ? model.file : model.path
		const page = (cursor: string | null) =>
			FolderPage(h, {
				key: `page:${model.path}:${cursor ?? "first"}`,
				props: {
					kind,
					session,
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
			h.p.attrs(sx(styles.note)).children(kind === "bot" ? BOT_FILES_NOTE : FILES_NOTE),
			// an older agent service can't search either: no box that could find nothing
			Option.getOrNull(Option.map(AsyncResult.error(h.queries.top), refusalWords)) !== OLDER_HOST &&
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
						props: { kind, session, query: model.searched },
						onEmit: ({ path }) => PanelMessage.OpenedFile({ path }),
					})
				: h.div.attrs(sx(styles.panel)).children(
						h.div.attrs(sx(styles.head)).children(
							h.h3.attrs(sx(styles.title)).children(here),
							(model.file !== null || model.path !== "/") &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", PanelMessage.ClickedBack())
									.children(model.file !== null ? "Back to the folder" : "Up one folder"),
						),
						model.file !== null
							? FileView(h, {
									key: `file:${model.file}`,
									props: { kind, session, path: model.file },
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
			Option.getOrUndefined(AsyncResult.value(h.queries.offers))?.savedFiles === true &&
				Button(h, { size: "sm", emphasis: "ghost" })
					.attrs({ "aria-pressed": h.props.open ? "true" : "false" })
					.on("click", ButtonMessage.Pressed())
					.children("Files"),
		),
})

/** The reads the Files panel makes, wired once with the app's other Code services. */
export const CodeFilesReads = Layer.mergeAll(
	HostOffers.layer.pipe(Layer.provide(CodeClient.layer)),
	FolderOf.layer.pipe(Layer.provide([CodeClient.layer, BotClient.layer])),
	FileOf.layer.pipe(Layer.provide([CodeClient.layer, BotClient.layer])),
	FoundIn.layer.pipe(Layer.provide([CodeClient.layer, BotClient.layer])),
)
