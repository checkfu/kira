import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { Command, Head, Mount, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import type { DataTable } from "@kira/board/DataTables"
import type { DocListed } from "@kira/board/Docs"
import { keptDrawn } from "./Drawn.ts"
import { Making } from "./Making.ts"
import { AsyncResult } from "effect/reactivity"
import { ago } from "./Dates.ts"
import { LIST_ROW } from "./Density.ts"
import {
	CreateDoc,
	CreateTable,
	Docs,
	DuplicateFile,
	EditDoc,
	failureText,
	NOT_LOADED,
	TablesOf,
	UNTITLED,
	UNTITLED_TABLE,
} from "./Kira.ts"
import { failedRead, NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { AppRoute, tableHref } from "./routes.ts"
import { FrameIcon, Page } from "./ui/uicontext/components/AppFrame.ts"
import { NewEntry } from "./NewEntry.ts"
import { copiedDocToast } from "./doc/Moving.ts"
import { ARCHIVE, DUPLICATE, FILE_ENTRIES, RENAME } from "./FileRowActions.ts"
import { RenameEvents, RenameFileDialog } from "./RenameFile.ts"
import { entriesOf, factsOf } from "./doc/Entries.ts"
import type { Entry } from "./doc/Entries.ts"
import { EntryIcon } from "./doc/Icon.ts"
import { FileGrid } from "./doc/FileGrid.ts"
import { FileView, KeepFileView, ReadFileView } from "./doc/FileView.ts"
import { ReadVisited, Visited, VISITS_SHOWN } from "./doc/Visits.ts"
import { OpenFile, OpenFileEvents } from "./design/OpenFile.ts"
import { Button, buttonStyle } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx, visuallyHidden } from "./ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

const styles = stylex.create({
	// the page header's create action, as the issue list's "New issue" (IssuesPage.ts)
	create: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.base,
		fontWeight: 500,
		gap: 6,
	},
	// the docs opened last, over the list of them all: a row of links, on a phone two to a line
	visits: { display: "flex", flexDirection: "column", gap: 6, paddingInline: 16, paddingBlock: 12 },
	visitsName: { margin: 0, fontSize: font.sm, fontWeight: 500, color: color.muted },
	visited: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))",
		gap: 8,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	visit: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		minHeight: density.field,
		paddingInline: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 6,
		color: color.fg,
		fontSize: font.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	visitTitle: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	picks: {
		position: "relative",
		cursor: "pointer",
		color: { default: color.muted, ":hover": color.fg },
		fontSize: font.base,
		fontWeight: 500,
		outline: { default: "none", ":focus-within": `2px solid ${color.focusRing}` },
		outlineOffset: -1,
	},
	actions: { display: "flex", alignItems: "center", gap: 8 },
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

const DocsPageMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	/** a design file saved from another app, picked or dropped here */
	PickedFile: { file: Schema.instanceOf(globalThis.File) },
	ClosedFile: {},
	OpenedFile: { ids: Schema.Array(Schema.String) },
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	/** a copy of a file was made: it opens, and a notice offers Undo */
	Duplicated: { id: Schema.String, title: Schema.String },
	/** Docs' page makes tables too, as its sidebar does: a phone's sidebar is put away */
	ClickedNewTable: {},
	CreatedTable: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	ReadVisits: { visited: Visited },
	ReadView: { view: FileView },
	PickedView: { view: FileView },
	/** a pick in a row's menu: Rename, Duplicate or Archive, for the file of that row */
	RequestedAction: { action: Schema.String, items: Schema.Array(Schema.String) },
	ClosedRename: {},
	/** a file put away, or why it was not */
	Archived: { reason: Schema.NullOr(Schema.String) },
})

const openedFileToast = (count: number) =>
	showToast({
		id: "design:opened",
		title: `Opened as ${count} designs`,
		variant: "success",
	})

const FILE_MENU = { fields: [], entries: FILE_ENTRIES }

/** What differs between docs and design files: the words, the picture, and where a new one opens. */
const KINDS = {
	doc: {
		heading: "Docs",
		none: "No docs yet",
		noun: { one: "doc", other: "docs" },
		failed: "the docs",
		noneHint:
			"Write a spec, a plan or notes. A doc can sit on its own, in a project or on an issue. Tables are here too, for rows of anything. Start a doc with New doc; the arrow beside it starts a table.",
		art: "docs",
		route: (id: string) => AppRoute.Doc({ params: { id } }),
	},
	design: {
		heading: "Designs",
		create: "New design",
		none: "No designs yet",
		noun: { one: "design", other: "designs" },
		failed: "the designs",
		noneHint:
			"Draw a screen on a canvas whose layers are real HTML and CSS. A design can sit on its own, in a project or on an issue. Start one with New design.",
		art: "canvas",
		route: (id: string) => AppRoute.Design({ params: { id }, search: {} }),
	},
	whiteboard: {
		heading: "Whiteboards",
		create: "New whiteboard",
		none: "No whiteboards yet",
		noun: { one: "whiteboard", other: "whiteboards" },
		failed: "the whiteboards",
		noneHint:
			"Sketch an idea by hand: shapes, arrows, notes and a pen. A whiteboard can sit on its own, in a project or on an issue. Start one with New whiteboard.",
		art: "board",
		route: (id: string) => AppRoute.Whiteboard({ params: { id }, search: {} }),
	},
} as const

/** What each row says beside its name. */
const FIELDS: ReadonlyArray<Property> = [
	{ key: "edited", label: "Edited", kind: "text", readOnly: "When it was last changed" },
	{ key: "created", label: "Created", kind: "text", readOnly: "When it was made" },
]

/** A row's mark before its name: which of the two it is, or a doc's own icon. */
const markOf = (entry: Entry): string =>
	entry._tag === "Table" ? "table" : (entry.doc.icon ?? "doc")

/** Which of the two a row of Docs is, by its mark before the name. */
const whichOf = (entries: ReadonlyArray<Entry>): Property => ({
	key: "which",
	label: "Kind",
	kind: "select",
	readOnly: "A doc or a table",
	options: [
		{ value: "doc", label: "Doc", glyph: { _tag: "Text", text: "", icon: "doc" } },
		{ value: "table", label: "Table", glyph: { _tag: "Text", text: "", icon: "table" } },
		...[
			...new Set(
				entries.flatMap((entry) =>
					entry._tag === "Doc" && entry.doc.icon !== null ? [entry.doc.icon] : [],
				),
			),
		].map((icon) => ({ value: icon, label: "Doc", glyph: { _tag: "Text" as const, text: icon } })),
	],
})

const itemOf = (entry: Entry, href: string, now: number | null): Item => {
	const { id, title, updatedAt, createdAt } = factsOf(entry)
	return {
		id,
		title,
		href,
		values: {
			which: markOf(entry),
			edited: ago(updatedAt, now),
			created: ago(createdAt, now),
		},
	}
}

/** The kinds this screen lists. */
const Listed = Schema.Literals(["doc", "design", "whiteboard"])

/** Docs (or design files) with none open: where to start. With none yet it says so, and starts the first. */
export const DocsPage = Html.component({
	name: "DocsPage",
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({ kind: Listed }),
	// a doc on its way: a second press makes nothing
	model: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		making: Making,
		visited: Visited,
		/** designs as cards or as rows, as their person last chose in this browser */
		view: FileView,
		/** they chose here, so it is kept */
		picked: Schema.Boolean,
		/** the design file being opened */
		opening: Schema.NullOr(Schema.instanceOf(globalThis.File)),
		/** the file a row's Rename is asking a name for */
		renaming: Schema.NullOr(Schema.Struct({ id: Schema.String, was: Schema.String })),
	}),
	message: DocsPageMessage,
	queries: {
		preferences: ownKeysQuery,
		docs: { query: Docs, args: ({ props }) => ({ filter: { kind: props.kind } }) },
		// tables are listed among the docs, those in a doc too
		tables: {
			query: TablesOf,
			args: ({ props }) => (props.kind === "doc" ? { inDocs: true } : undefined),
		},
	},
}).make({
	init: () => ({
		error: null,
		making: "ready" as const,
		visited: [],
		view: "grid" as const,
		picked: false,
		opening: null,
		renaming: null,
	}),
	update: ($, message) =>
		DocsPageMessage.match(message, {
			ClickedNew: () =>
				$.model.making === "making"
					? $.model
					: $.evolve({ error: null, making: "making" }).run(
							CreateDoc.make({ doc: { kind: $.props.kind, title: UNTITLED } }).pipe(
								Command.match({
									onSuccess: (doc) => DocsPageMessage.Created({ id: doc.id, reason: null }),
									onFailure: (failure) =>
										DocsPageMessage.Created({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason, making: "ready" })
					: $.evolve({ making: "ready" }).run(
							Router.push(AppRoute, KINDS[$.props.kind].route(id)).pipe(Command.asNoop),
						),
			PickedFile: ({ file }) => $.evolve({ error: null, opening: file }),
			ClosedFile: () => $.evolve({ opening: null }),
			OpenedFile: ({ ids }) => {
				const [only, ...more] = ids
				const closed = $.evolve({ opening: null })
				// one is opened; of several, each is at the top of the list
				return only === undefined
					? closed
					: more.length > 0
						? closed.send(ToastProvider, openedFileToast(ids.length))
						: closed.run(Router.push(AppRoute, KINDS.design.route(only)).pipe(Command.asNoop))
			},
			Duplicated: ({ id, title }) =>
				$.evolve({ making: "ready" })
					.send(ToastProvider, copiedDocToast(id, title))
					.run(Router.push(AppRoute, KINDS[$.props.kind].route(id)).pipe(Command.asNoop)),
			ClickedNewTable: () =>
				$.model.making === "making"
					? $.model
					: $.evolve({ error: null, making: "making" }).run(
							CreateTable.make({ title: UNTITLED_TABLE }).pipe(
								Command.match({
									onSuccess: (id) => DocsPageMessage.CreatedTable({ id, reason: null }),
									onFailure: (failure) =>
										DocsPageMessage.CreatedTable({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			CreatedTable: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason, making: "ready" })
					: $.evolve({ making: "ready" }).run(
							Router.push(AppRoute, AppRoute.Table({ params: { id } })).pipe(Command.asNoop),
						),
			ReadVisits: ({ visited }) => $.evolve({ visited }),
			ReadView: ({ view }) => $.evolve({ view }),
			PickedView: ({ view }) => $.evolve({ view, picked: true }),
			RequestedAction: ({ action, items }) => {
				const id = items[0]
				const listed = Option.getOrUndefined(stillOpen($.queries.docs))?.find(
					(doc) => doc.id === id,
				)
				if (id === undefined || listed === undefined) {
					return $.model
				}
				switch (action) {
					case RENAME:
						return $.evolve({ error: null, renaming: { id, was: listed.title } })
					case DUPLICATE:
						return $.model.making === "making"
							? $.model
							: $.evolve({ error: null, making: "making" }).run(
									DuplicateFile.make({ id }).pipe(
										Command.match({
											onSuccess: (doc) =>
												DocsPageMessage.Duplicated({ id: doc.id, title: doc.title }),
											onFailure: (failure) =>
												DocsPageMessage.Created({ id: null, reason: failureText(failure) }),
										}),
									),
								)
					case ARCHIVE:
						return $.evolve({ error: null }).run(
							EditDoc.make({ id, field: "archived", was: false, to: true }).pipe(
								Command.match({
									onSuccess: () => DocsPageMessage.Archived({ reason: null }),
									onFailure: (failure) =>
										DocsPageMessage.Archived({ reason: failureText(failure) }),
								}),
							),
						)
					default:
						return $.model
				}
			},
			ClosedRename: () => $.evolve({ renaming: null }),
			Archived: ({ reason }) => (reason === null ? $.model : $.evolve({ error: reason })),
		}),
	head: ({ props }) => [Head.title(KINDS[props.kind].heading)],
	// SEEN in the bug bash: with some made, the page said "Pick a design" beside the sidebar, unlike
	// every other app's own page, which lists its things. It lists them, newest edit first, and
	// starts one from the header's right, as Issues and Automations do; the sidebar stays
	view: keptDrawn((h, model) => {
		const kind = KINDS[h.props.kind]
		const now = nowOf(h)
		const both = h.props.kind === "doc"
		/** what could not be read, or null */
		const failed = AsyncResult.isFailure(h.queries.docs)
			? kind.failed
			: both && AsyncResult.isFailure(h.queries.tables)
				? "the tables"
				: null
		// archived ones are not in the sidebar: not here either
		const shown = entriesOf(
			Option.getOrElse(stillOpen(h.queries.docs), (): ReadonlyArray<DocListed> => []),
			Option.getOrElse(stillOpen(h.queries.tables), (): ReadonlyArray<DataTable> => []),
		)
			.filter((entry) => !factsOf(entry).archived)
			.toSorted((a, b) => factsOf(b).updatedAt - factsOf(a).updatedAt)
		const hrefOf = (entry: Entry) =>
			entry._tag === "Doc" ? AppRoute.print(kind.route(entry.doc.id)) : tableHref(entry.table.id)
		const visits = both
			? model.visited
					.flatMap((id) => shown.find((entry) => factsOf(entry).id === id) ?? [])
					.slice(0, VISITS_SHOWN)
			: []
		// with none there is nothing to picture: the list says how to start
		const asCards = h.props.kind === "design" && model.view === "grid" && shown.length > 0
		const page = Page(
			h,
			{
				trail: [{ label: kind.heading }],
				// the sidebar's New is here too: a phone puts the sidebar away
				actions:
					"create" in kind
						? h.div.attrs(sx(styles.actions)).children(
								h.props.kind === "design" &&
									shown.length > 0 &&
									SegmentedControl(h, {
										key: "view",
										label: "Show designs as",
										size: "sm",
										value: model.view,
										options: [
											{ value: "grid", label: "Grid" },
											{ value: "list", label: "List" },
										],
										onChange: (value) =>
											DocsPageMessage.PickedView({ view: value === "list" ? "list" : "grid" }),
									}),
								h.props.kind === "design" &&
									!lookingOf(h) &&
									h.label
										.attrs(sx(...buttonStyle({ size: "sm", emphasis: "ghost" }), styles.picks))
										.children(
											h.input
												.attrs({
													type: "file",
													"aria-label": "Open a file",
													title: "Open a design file saved from another app",
													...sx(visuallyHidden),
												})
												.value("")
												.on("change", ({ files }) =>
													files[0] ? DocsPageMessage.PickedFile({ file: files[0] }) : undefined,
												),
											h.span.attrs({ "aria-hidden": "true" }).children("Open file"),
										),
								!lookingOf(h) &&
									Button(h, { size: "sm", emphasis: "ghost", style: styles.create })
										.on("click", DocsPageMessage.ClickedNew())
										.children(FrameIcon(h, "plus"), kind.create),
							)
						: NewEntry(h, {
								key: "new",
								props: { look: "header" },
								onEmit: {
									ChoseDoc: () => DocsPageMessage.ClickedNew(),
									ChoseTable: () => DocsPageMessage.ClickedNewTable(),
								},
							}),
			},
			model.error !== null &&
				InlineNotice(h, { tone: "danger", text: model.error, comesIntoView: true }),
			// one of the two lists missing from what is shown
			shown.length > 0 &&
				(failedRead(h, kind.failed, h.queries.docs) ??
					(both ? failedRead(h, "the tables", h.queries.tables) : null)),
			both &&
				h.span
					.key("visits-read")
					.attrs({ hidden: "" })
					.onMount(
						ReadVisited().pipe(Mount.map((visited) => DocsPageMessage.ReadVisits({ visited }))),
					),
			h.props.kind === "design" &&
				h.span
					.key("view-read")
					.attrs({ hidden: "" })
					.onMount(ReadFileView().pipe(Mount.map((view) => DocsPageMessage.ReadView({ view })))),
			model.picked &&
				h.span
					.key(`view-kept:${model.view}`)
					.attrs({ hidden: "" })
					.onMount(KeepFileView({ view: model.view })),
			visits.length > 0 &&
				h.section
					.key("visits")
					.attrs({ "aria-label": "Recently visited", ...sx(styles.visits) })
					.children(
						h.h2.attrs(sx(styles.visitsName)).children("Recently visited"),
						h.ul
							.attrs(sx(styles.visited))
							.children(
								visits.map((entry) =>
									h.li
										.key(factsOf(entry).id)
										.children(
											h.a
												.attrs({ href: hrefOf(entry), ...sx(styles.visit) })
												.children(
													EntryIcon(h, entry, 14),
													h.span.attrs(sx(styles.visitTitle)).children(factsOf(entry).title),
												),
										),
								),
							),
					),
			asCards &&
				FileGrid(h, {
					label: kind.heading,
					docs: shown.flatMap((entry) => (entry._tag === "Doc" ? [entry.doc] : [])),
					hrefOf: (doc) => AppRoute.print(kind.route(doc.id)),
					now,
					looking: lookingOf(h),
					onDuplicate: (id) => DocsPageMessage.RequestedAction({ action: DUPLICATE, items: [id] }),
					onArchive: (id) => DocsPageMessage.RequestedAction({ action: ARCHIVE, items: [id] }),
				}),
			!asCards &&
				h.div.attrs(sx(styles.list)).children(
					RecordList(h, {
						props: {
							ownKeys: ownKeysOf(h),
							pageKeys: true,
							rowHeight: LIST_ROW,
							label: kind.heading,
							heads: "Name",
							records: shown.map((entry) => itemOf(entry, hrefOf(entry), now)),
							loading:
								AsyncResult.isInitial(h.queries.docs) ||
								(both && AsyncResult.isInitial(h.queries.tables)),
							fields: both ? [whichOf(shown), ...FIELDS] : FIELDS,
							// on a phone one time is enough, and it says which: Created is left out there
							columns: [
								...(both ? [{ key: "which", at: "start" as const, iconOnly: true }] : []),
								{ key: "edited", trail: true },
								{ key: "created", wide: true },
							],
							barFields: false,
							noPeekButton: true,
							selectable: false,
							// a design or a whiteboard: its row says what a file may be given without opening it
							...(both || lookingOf(h) ? {} : { menu: FILE_MENU }),
							noun: kind.noun,
							// the list's empty state draws the docs picture; designs and whiteboards have none in it
							empty: {
								...(failed !== null
									? { title: `Couldn't load ${failed}`, hint: NOT_LOADED }
									: { title: kind.none, hint: kind.noneHint }),
								...(kind.art === "docs" ? { art: "docs" as const } : {}),
							},
						},
						slots: {
							empty:
								failed !== null
									? NotLoaded(h, { key: "not-loaded", props: { what: failed } })
									: null,
						},
						onEmit: only({
							RequestedAction: ({ action, items }) =>
								DocsPageMessage.RequestedAction({ action, items }),
						}),
					}),
				),
			model.opening !== null &&
				OpenFile(h, {
					key: "open-file",
					props: { file: model.opening },
					onEmit: (event) =>
						OpenFileEvents.match(event, {
							Closed: () => DocsPageMessage.ClosedFile(),
							Opened: ({ ids }) => DocsPageMessage.OpenedFile({ ids }),
						}),
				}),
			model.renaming !== null &&
				RenameFileDialog(h, {
					key: `rename:${model.renaming.id}`,
					props: { ...model.renaming, noun: kind.noun.one },
					onEmit: (event) =>
						RenameEvents.match(event, { Closed: () => DocsPageMessage.ClosedRename() }),
				}),
		)
		return h.props.kind === "design" && !lookingOf(h)
			? page
					.dropTarget({ accepts: ["Files"], dropEffect: "copy" })
					.on("drop", ({ files }) =>
						files[0] ? DocsPageMessage.PickedFile({ file: files[0] }) : undefined,
					)
			: page
	}),
})
