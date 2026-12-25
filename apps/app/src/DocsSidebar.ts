import { lookingOf, lookingSource } from "./Looking.ts"
import { DEPTH } from "@kira/board/Docs"
import type { DocListed } from "@kira/board/Docs"
import type { DataTable } from "@kira/board/DataTables"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ListNavigation } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { Making } from "./Making.ts"
import type { AsyncResult } from "effect/reactivity"
import {
	CreateDoc,
	DuplicateFile,
	CreateTable,
	Docs,
	EditDoc,
	failureText,
	liveProjectsOf,
	MoveDoc,
	Projects,
	settledAs,
	TablesOf,
	UNTITLED,
	UNTITLED_TABLE,
} from "./Kira.ts"
import { ago } from "./Dates.ts"
import { failedRead } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { docsAbove } from "./doc/Above.ts"
import {
	aimedAt,
	Move,
	archivedDocToast,
	copiedDocToast,
	movedToast,
	notDoneToast,
	notMovedToast,
	NOWHERE,
	placeOf,
	RowDrag,
	samePlace,
	STILL,
	whereTo,
} from "./doc/Moving.ts"
import type { Aim, Place } from "./doc/Moving.ts"
import { dragSort, dragSortAttrs } from "./ui/uicontext/components/DragSort.ts"
import { entriesOf, entriesUnder, factsOf } from "./doc/Entries.ts"
import type { Entry } from "./doc/Entries.ts"
import { EntryIcon } from "./doc/Icon.ts"
import { NewEntry } from "./NewEntry.ts"
import { DocRowActions } from "./doc/RowActions.ts"
import { CopyText, linkCopied } from "./Clipboard.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { docBranch } from "./docBranch.stylex.ts"
import { FileRowActions, FileRowActionsEvents } from "./FileRowActions.ts"
import { AppRoute, designHref, docHref, tableHref, whiteboardHref } from "./routes.ts"
import { OpenedByKey } from "./doc/OpenedByKey.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import {
	archivedShelf,
	Shelf,
	SHUT,
	sidebar,
	sidebarHeading,
	sidebarIcon,
	toggledShelf,
} from "./Sidebar.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "./StillOpen.ts"

// Docs' sidebar: every doc and table at the top, with what is inside each doc under it, and one
// New, which offers both. Docs and tables are one list (doc/Entries.ts): a table is a row with a
// table's icon, and holds nothing. Docs on an issue are listed on their issue. A doc folds the docs inside it away
// from a chevron in its icon's place, there while the row is pointed at, or always on a touch
// screen; one with none inside starts folded, and opened says so. At a row's end are "+", a new
// doc inside it, and "…" (doc/RowActions.ts), there while the row is pointed at or holds the focus. Opening a doc inside a fold made from another page opens the fold, to show where it is.
//
// With focus on a doc, Down and Up go to the doc drawn below and above it, through folds that are
// open and on under each project's name, and Home and End to the first and the last. The first and
// the last doc leave the key they have no use for to the page, and so does any arrow held with
// another key.
//
// A doc moves by dragging its row (doc/Moving.ts): onto the middle of another it goes inside it, and
// near a row's top or bottom edge it goes to that row's level. The doc or the level it would go to
// is marked while dragging. Docs keep no order, so no line promises a place between two rows. A
// finger rests on a row to pick it up.
//
// Design files are docs of another kind and have the same sidebar: listed flat under their
// project, since nothing sits inside one.
//
// An archived doc leaves the list. At the foot, folded away until asked for and there only while
// something is archived, the archived ones are listed flat: each opens its page, which offers to
// restore it. A doc put away with an archived doc above it is not listed: it comes back with that one.

/** What differs between the two kinds: the words, the icon, and where a row leads. */
const KINDS = {
	doc: {
		heading: "Docs",
		failed: "the docs",
		icon: "doc",
		href: docHref,
		route: (id: string) => AppRoute.Doc({ params: { id } }),
	},
	design: {
		heading: "Designs",
		create: "New design",
		failed: "the designs",
		icon: "palette",
		href: designHref,
		route: (id: string) => AppRoute.Design({ params: { id }, search: {} }),
	},
	whiteboard: {
		heading: "Whiteboards",
		create: "New whiteboard",
		failed: "the whiteboards",
		icon: "shapes",
		href: whiteboardHref,
		route: (id: string) => AppRoute.Whiteboard({ params: { id }, search: {} }),
	},
} as const

/** The kinds this screen lists. */
const Listed = Schema.Literals(["doc", "design", "whiteboard"])

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	// when it last changed, dim at the row's end: what tells one "Untitled" from the next
	when: {
		marginInlineStart: "auto",
		flexShrink: 0,
		// as wide as the actions that take its place
		minWidth: 52,
		textAlign: "end",
		fontSize: font.meta,
		color: color.faint,
		opacity: {
			default: 1,
			[stylex.when.ancestor(":hover", docBranch)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 0,
			},
			[stylex.when.ancestor(":has(:focus-visible)", docBranch)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 0,
			},
		},
	},
	// what can be done to the doc, over the time at the row's end; with a finger beside it
	actions: {
		position: "absolute",
		insetInlineEnd: 4,
		insetBlockStart: 0,
		height: density.navRow,
		display: "flex",
		alignItems: "center",
		opacity: {
			default: 0,
			[stylex.when.ancestor(":hover", docBranch)]: 1,
			[stylex.when.ancestor(":has(:focus-visible)", docBranch)]: 1,
			// its menu is open, and the pointer is in it
			[stylex.when.ancestor(":has([aria-haspopup][aria-expanded=true])", docBranch)]: 1,
			"@media (hover: none)": 1,
		},
	},
	// room for the actions a finger always has
	acted: { paddingInlineEnd: { default: 8, "@media (hover: none)": 48 } },
	// an opened doc with nothing inside it
	none: {
		display: "flex",
		alignItems: "center",
		height: density.navRow,
		fontSize: font.base,
		color: color.faint,
	},
	error: { paddingInline: 8 },
	// a doc's row, with the chevron over its icon when it has docs inside. The space between two
	// rows is inside the rows, so a drag between them is always over one
	branch: {
		position: "relative",
		display: "flex",
		flexDirection: "column",
		flexShrink: 0,
		paddingBlockEnd: 2,
		WebkitTouchCallout: "none",
		userSelect: { default: null, "@media (pointer: coarse)": "none" },
	},
	// the row of the doc a dragged one would go inside
	into: { backgroundColor: color.pressed, boxShadow: `inset 0 0 0 2px ${color.focusRing}` },
	// the rows of one level: the top of the workspace, or of a project
	level: { display: "flex", flexDirection: "column", borderRadius: 6 },
	intoLevel: { boxShadow: `inset 0 0 0 2px ${color.focusRing}` },
	// the doc's icon gives way to the chevron while the row is pointed at or focused
	icon: {
		display: "flex",
		flexShrink: 0,
		opacity: {
			default: 1,
			[stylex.when.ancestor(":hover", docBranch)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 0,
			},
			[stylex.when.ancestor(":focus-within", docBranch)]: 0,
			"@media (hover: none)": 0,
		},
	},
	fold: {
		position: "absolute",
		// in the middle of the row, whose height a finger's is more than a mouse's
		insetBlockStart: `calc((${density.navRow} - 20px) / 2)`,
		display: "grid",
		placeItems: "center",
		width: 20,
		height: 20,
		padding: 0,
		borderWidth: 0,
		borderRadius: 4,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
		opacity: {
			default: 0,
			[stylex.when.ancestor(":hover", docBranch)]: {
				default: null,
				"@media (hover: hover) and (pointer: fine)": 1,
			},
			[stylex.when.ancestor(":focus-within", docBranch)]: 1,
			// nothing to point with: always there
			"@media (hover: none)": 1,
		},
	},
	chevron: { display: "flex", transitionProperty: "transform", transitionDuration: "120ms" },
	folded: { transform: "rotate(-90deg)" },
})

/** "No docs inside" stands under the doc's title. */
const noneAt = stylex.create({
	l0: { paddingInlineStart: 45 },
	l1: { paddingInlineStart: 59 },
	l2: { paddingInlineStart: 73 },
	l3: { paddingInlineStart: 87 },
	l4: { paddingInlineStart: 101 },
})
const NONE_AT = [noneAt.l0, noneAt.l1, noneAt.l2, noneAt.l3, noneAt.l4]

/** The chevron sits over the icon, which moves in with the doc's level. */
const foldAt = stylex.create({
	l0: { insetInlineStart: 5.5 },
	l1: { insetInlineStart: 19.5 },
	l2: { insetInlineStart: 33.5 },
	l3: { insetInlineStart: 47.5 },
	l4: { insetInlineStart: 61.5 },
})
const FOLD_AT = [foldAt.l0, foldAt.l1, foldAt.l2, foldAt.l3, foldAt.l4]

/** A doc sits further in for each doc it is inside: five levels at most. */
const indent = stylex.create({
	l0: { paddingInlineStart: 8 },
	l1: { paddingInlineStart: 22 },
	l2: { paddingInlineStart: 36 },
	l3: { paddingInlineStart: 50 },
	l4: { paddingInlineStart: 64 },
})
const INDENT = [indent.l0, indent.l1, indent.l2, indent.l3, indent.l4]

/** Where a dragged row is: over doc `into`'s row, `y` down its `height`. */
const Over = { item: Schema.String, into: Schema.String, y: Schema.Finite, height: Schema.Finite }

export const DocsSidebarMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	/** a copy of a file was made: it opens, and a notice offers Undo */
	Duplicated: { id: Schema.String, title: Schema.String },
	ClickedNewTable: {},
	CreatedTable: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	/** Enter on a doc in the list: it opens with the caret in its title */
	EnteredDoc: { id: Schema.String },
	MarkedDoc: { id: Schema.String },
	/** an arrow key, Home or End on a doc: focus goes to the doc it leads to */
	MovedTo: { id: Schema.String },
	ToggledFold: { id: Schema.String, fold: Schema.Boolean },
	ToggledArchived: {},
	/** a doc with none inside was opened, which says so, or shut again */
	ToggledNone: { id: Schema.String },
	/** what a row's actions ask for */
	AskedNewInside: { id: Schema.String },
	AskedCopyLink: { id: Schema.String, title: Schema.String },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	AskedArchive: { id: Schema.String, title: Schema.String },
	/** a design's or a whiteboard's row asks for a copy of it, which opens once the board has it */
	AskedDuplicate: { id: Schema.String },
	Archived: { id: Schema.String, title: Schema.String, reason: Schema.NullOr(Schema.String) },
	Renamed: { id: Schema.String, was: Schema.String, to: Schema.String },
	RenameSettled: { reason: Schema.NullOr(Schema.String) },
	Placed: { id: Schema.String, home: Schema.NullOr(Schema.String) },
	/** a doc's row was picked up, is over another row or over none, and was let go on one or put back */
	PickedUp: { id: Schema.String },
	DraggedOver: Over,
	DraggedOff: {},
	DroppedOn: Over,
	PutBack: {},
	Moved: {
		move: Move,
		title: Schema.String,
		to: Schema.String,
		reason: Schema.NullOr(Schema.String),
	},
})

/** Dragging a doc's row onto the others. */
export const DocRowDrag = dragSort("DocsSidebar.Drag", (event) => {
	switch (event.phase) {
		case "start": {
			return DocsSidebarMessage.PickedUp({ id: event.item })
		}
		case "over": {
			return DocsSidebarMessage.DraggedOver(event)
		}
		case "leave": {
			return DocsSidebarMessage.DraggedOff()
		}
		case "dropOn": {
			return DocsSidebarMessage.DroppedOn(event)
		}
		case "cancel": {
			return DocsSidebarMessage.PutBack()
		}
		// the list has no zones, so nothing is sorted into one
		case "drop":
		case "sorted": {
			return undefined
		}
	}
})

/** A doc's row, by the doc's id: where the arrow keys put focus. */
const Row = Html.ref("DocsSidebar.doc", "a")

/** Marks the doc as opened by key. Going to it comes after, so its page finds the mark. */
const MarkOpened = AppCommand.make(
	"DocsSidebar.MarkOpened",
	{ args: { id: Schema.String } },
	({ id }) =>
		Effect.gen(function* () {
			const opened = yield* OpenedByKey
			opened.mark(id)
			return DocsSidebarMessage.MarkedDoc({ id })
		}),
)

/** A row as the list draws it, or that a doc holds none: `level` is how many docs it is inside. */
type Shown = (Entry | { readonly _tag: "NoneInside"; readonly doc: DocListed }) & {
	readonly level: number
}

/** The docs read, or none yet. */
const docsOf = (read: AsyncResult.AsyncResult<ReadonlyArray<DocListed>, unknown>) =>
	Option.getOrElse(stillOpen(read), (): ReadonlyArray<DocListed> => [])

/** The live tables read, or none yet. */
const tablesOf = (read: AsyncResult.AsyncResult<ReadonlyArray<DataTable>, unknown>) =>
	Option.getOrElse(stillOpen(read), (): ReadonlyArray<DataTable> => []).filter(
		(table) => !table.archived,
	)

const sameAim = (a: Aim, b: Aim): boolean =>
	a._tag === "To" && b._tag === "To" ? samePlace(a.place, b.place) : a._tag === b._tag

const DocsSidebarShown = Html.component({
	name: "DocsSidebar",
	// its words in the reader's language, and the shell's shared time for "5m ago"
	reads: { looking: lookingSource, locale: localeSource, now: nowSource },
	props: Schema.Struct({
		kind: Listed,
		current: Schema.NullOr(Schema.String),
		/** on the docs' own page, where a phone has no sidebar beside it: the page already names the kind */
		bare: Schema.optional(Schema.Boolean),
	}),
	// the docs folded away here, each with the page open when it was folded: their docs inside
	// don't show
	model: Schema.Struct({
		error: Schema.NullOr(Schema.String),
		/** a doc or a table on its way: a second press makes nothing */
		making: Making,
		folded: Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
		archived: Shelf,
		/** the docs with none inside that were opened; a page kept by an earlier build has none */
		opened: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** a page kept by an earlier build has none */
		drag: RowDrag.pipe(Schema.withDecodingDefaultKey(Effect.succeed<RowDrag>(STILL))),
	}),
	message: DocsSidebarMessage,
	// a drag is not after Back, forward or a reload: nothing holds the row then
	restore: (model) => ({ ...model, drag: STILL }),
	queries: {
		docs: { query: Docs, args: ({ props }) => ({ filter: { kind: props.kind } }) },
		// the archived ones too: the list at the foot keeps those archived themselves
		all: { query: Docs, args: ({ props }) => ({ filter: { kind: props.kind, archived: true } }) },
		projects: { query: Projects, args: () => ({}) },
		// those in a doc too: each is drawn under its doc
		tables: {
			query: TablesOf,
			args: ({ props }) => (props.kind === "doc" ? { inDocs: true } : undefined),
		},
		// the archived ones too: an archived table waits in the list at the foot, as a doc does
		allTables: {
			query: TablesOf,
			args: ({ props }) => (props.kind === "doc" ? { archived: true } : undefined),
		},
	},
}).make({
	init: () => ({
		error: null,
		making: "ready" as const,
		folded: {},
		archived: SHUT,
		drag: STILL,
		opened: [],
	}),
	update: ($, message) => {
		/** Makes a doc, which opens once the board has it. */
		const creating = (doc: { title: string; kind?: typeof Listed.Type; home?: string }) =>
			$.evolve({ error: null, making: "making" }).run(
				CreateDoc.make({ doc }).pipe(
					Command.match({
						onSuccess: (made) => DocsSidebarMessage.Created({ id: made.id, reason: null }),
						onFailure: (failure) =>
							DocsSidebarMessage.Created({ id: null, reason: failureText(failure) }),
					}),
				),
			)
		/** Moves `doc` to `place`, where the list shows it at once, and says where it went. */
		const moving = (doc: DocListed, place: Place) => {
			const move: Move = { id: doc.id, from: placeOf(doc), to: place }
			const to = whereTo(place, docsOf($.queries.docs), liveProjectsOf($.queries.projects))
			return $.evolve({
				drag: STILL,
				// a doc folded away opens, to show what went inside it
				folded: ({ [place.home?.slice("doc:".length) ?? ""]: _, ...rest }) => rest,
			}).run(
				MoveDoc.make(move).pipe(
					settledAs((reason) => DocsSidebarMessage.Moved({ move, title: doc.title, to, reason })),
				),
			)
		}
		return DocsSidebarMessage.match(message, {
			ClickedNew: () =>
				$.model.making === "making" ? $.model : creating({ kind: $.props.kind, title: UNTITLED }),
			EnteredDoc: ({ id }) => $.run(MarkOpened.make({ id })),
			MarkedDoc: ({ id }) =>
				$.run(Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(Command.asNoop)),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason, making: "ready" })
					: $.evolve({ making: "ready" }).run(
							Router.push(AppRoute, KINDS[$.props.kind].route(id)).pipe(Command.asNoop),
						),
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
									onSuccess: (id) => DocsSidebarMessage.CreatedTable({ id, reason: null }),
									onFailure: (failure) =>
										DocsSidebarMessage.CreatedTable({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			CreatedTable: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason, making: "ready" })
					: $.evolve({ making: "ready" }).run(
							Router.push(AppRoute, AppRoute.Table({ params: { id } })).pipe(Command.asNoop),
						),
			MovedTo: ({ id }) => $.run(HtmlCommand.focus(Row.at(id), () => Component.noop)),
			ToggledFold: ({ id, fold }) =>
				$.evolve({
					folded: ({ [id]: _, ...rest }) => (fold ? { ...rest, [id]: $.props.current } : rest),
				}),
			ToggledArchived: () => $.evolve({ archived: toggledShelf }),
			PickedUp: ({ id }) => $.evolve({ drag: { _tag: "Dragging", doc: id, aim: NOWHERE } }),
			DraggedOver: (over) => {
				const aim = aimedAt(docsOf($.queries.docs), over.item, over, tablesOf($.queries.tables))
				// each pixel is told: only a new aim draws anything
				return $.model.drag._tag === "Dragging" && sameAim($.model.drag.aim, aim)
					? $.model
					: $.evolve({ drag: { _tag: "Dragging", doc: over.item, aim } })
			},
			DraggedOff: () =>
				$.evolve({ drag: (drag) => (drag._tag === "Still" ? drag : { ...drag, aim: NOWHERE }) }),
			PutBack: () => $.evolve({ drag: STILL }),
			DroppedOn: (over) => {
				const docs = docsOf($.queries.docs)
				const doc = docs.find((each) => each.id === over.item)
				const aim = aimedAt(docs, over.item, over, tablesOf($.queries.tables))
				const put = $.evolve({ drag: STILL })
				if (doc === undefined || aim._tag === "Nowhere") {
					return put
				}
				if (aim._tag === "Refused") {
					return put.send(ToastProvider, notMovedToast(aim.why))
				}
				return moving(doc, aim.place)
			},
			ToggledNone: ({ id }) =>
				$.evolve({
					opened: (opened) =>
						opened.includes(id) ? opened.filter((each) => each !== id) : [...opened, id],
				}),
			// the doc opens on its own page, and the fold it is in opens to show it there
			AskedNewInside: ({ id }) =>
				$.model.making === "making" ? $.model : creating({ title: UNTITLED, home: `doc:${id}` }),
			AskedCopyLink: ({ id, title }) =>
				$.set($.model).run(
					CopyText.make({ text: docHref(id), here: true, title: linkCopied(title) }),
				),
			CopySettled: ({ title, copied }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
				),
			AskedDuplicate: ({ id }) =>
				$.model.making === "making"
					? $.model
					: $.evolve({ error: null, making: "making" }).run(
							DuplicateFile.make({ id }).pipe(
								Command.match({
									onSuccess: (made) =>
										DocsSidebarMessage.Duplicated({ id: made.id, title: made.title }),
									onFailure: (failure) =>
										DocsSidebarMessage.Created({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			AskedArchive: ({ id, title }) =>
				$.set($.model).run(
					EditDoc.make({ id, field: "archived", was: false, to: true }).pipe(
						settledAs((reason) => DocsSidebarMessage.Archived({ id, title, reason })),
					),
				),
			Archived: ({ id, title, reason }) =>
				$.set($.model).send(
					ToastProvider,
					reason === null
						? archivedDocToast(id, title)
						: notDoneToast("Couldn't archive the doc", reason),
				),
			Renamed: ({ id, was, to }) =>
				$.set($.model).run(
					EditDoc.make({ id, field: "title", was, to }).pipe(
						settledAs((reason) => DocsSidebarMessage.RenameSettled({ reason })),
					),
				),
			RenameSettled: ({ reason }) =>
				reason === null
					? $.model
					: $.set($.model).send(ToastProvider, notDoneToast("Couldn't rename the doc", reason)),
			Placed: ({ id, home }) => {
				const doc = docsOf($.queries.docs).find((each) => each.id === id)
				return doc === undefined ? $.model : moving(doc, { home, project: null })
			},
			Moved: ({ move, title, to, reason }) =>
				$.set($.model).send(
					ToastProvider,
					reason === null ? movedToast(move, title, to) : notMovedToast(reason),
				),
		})
	},
	view: (h, model) => {
		const props = h.props
		const kind = KINDS[props.kind]
		const listed = docsOf(h.queries.docs)
		// a design file or a whiteboard is listed flat, wherever it sits
		const docs = props.kind === "doc" ? listed : listed.map((doc) => ({ ...doc, home: null }))
		const tables = props.kind === "doc" ? tablesOf(h.queries.tables) : []
		const entries = entriesOf(docs, tables)
		const under = entriesUnder(entries)
		// a fold made from another page opens when the doc or table opened since is inside it
		const path = new Set(
			props.current === null
				? []
				: docsAbove(entries.map(factsOf), props.current).map((above) => above.id),
		)
		const inside = (doc: DocListed) => (under.get(`doc:${doc.id}`) ?? []).length > 0
		// one with none inside starts shut: opened, it says it has none
		const shut = (doc: DocListed) =>
			inside(doc)
				? doc.id in model.folded && (!path.has(doc.id) || model.folded[doc.id] === props.current)
				: !model.opened.includes(doc.id)
		// a doc and the docs shown inside it, each with how far in it sits
		const tree = (doc: DocListed, level: number): ReadonlyArray<Shown> => [
			{ _tag: "Doc", doc, level },
			...(shut(doc)
				? []
				: inside(doc)
					? (under.get(`doc:${doc.id}`) ?? []).flatMap((inner) => drawn(inner, level + 1))
					: [{ _tag: "NoneInside" as const, doc, level }]),
		]
		const drawn = (entry: Entry, level: number): ReadonlyArray<Shown> =>
			entry._tag === "Doc" ? tree(entry.doc, level) : [{ ...entry, level }]
		// docs with no project first, then each project's; a doc on an issue shows on its issue
		// designs and whiteboards are flat lists: the one changed last is first. Docs keep the
		// order of their tree
		const tops =
			props.kind === "doc"
				? (under.get(null) ?? [])
				: (under.get(null) ?? []).toSorted(
						(a, b) =>
							factsOf(b).updatedAt - factsOf(a).updatedAt ||
							(factsOf(a).id < factsOf(b).id ? 1 : -1),
					)
		const now = nowOf(h)
		const loose = tops
			.filter((entry) => factsOf(entry).project === null)
			.flatMap((entry) => drawn(entry, 0))
		const sections = liveProjectsOf(h.queries.projects)
			.map((project) => ({
				project,
				rows: tops
					.filter((entry) => factsOf(entry).project === project.id)
					.flatMap((entry) => drawn(entry, 0)),
			}))
			.filter((section) => section.rows.length > 0)
		// the rows as they are drawn, top to bottom: what the arrow keys move through
		const order = [...loose, ...sections.flatMap((section) => section.rows)].flatMap((shown) =>
			shown._tag === "NoneInside" ? [] : [factsOf(shown).id],
		)
		// archived themselves; those put away with one above them come back with it
		// each opens its page, which offers Restore
		const archived = [
			...Option.getOrElse(stillOpen(h.queries.all), () => []).flatMap((doc) =>
				doc.archived
					? [{ id: doc.id, title: doc.title, href: kind.href(doc.id), icon: kind.icon }]
					: [],
			),
			...(props.kind === "doc"
				? Option.getOrElse(stillOpen(h.queries.allTables), () => []).flatMap((table) =>
						table.archived
							? [
									{
										id: table.id,
										title: table.title,
										href: tableHref(table.id),
										icon: "grid" as const,
									},
								]
							: [],
					)
				: []),
		]
		// only docs of words hold others: design files and whiteboards are flat lists
		const nests = props.kind === "doc"
		// a design or a whiteboard: no docs inside it, and a menu of what a file may be given
		const files = props.kind !== "doc"
		// where letting go now would put the dragged doc, and whether that is this place
		const aim = model.drag._tag === "Dragging" ? model.drag.aim : NOWHERE
		const goes = (place: Place) => aim._tag === "To" && samePlace(aim.place, place)
		/** The rows at the top of the workspace, or of a project: marked while a doc would go there. */
		const level = (project: string | null, rows: ReadonlyArray<Shown>) => {
			const here = goes({ home: null, project })
			return h.div
				.key(`level:${project ?? ""}`)
				.attrs({
					"data-drop": here ? "level" : undefined,
					...sx(styles.level, here && styles.intoLevel),
				})
				.children(rows.map(row))
		}
		const link = (entry: Entry, level: number) => {
			const { id, title, updatedAt } = factsOf(entry)
			return (
				h.a
					.attrs({
						href: entry._tag === "Doc" ? kind.href(id) : tableHref(id),
						"aria-current": props.current === id ? "page" : undefined,
						...sx(
							sidebar.link,
							INDENT[level] ?? indent.l4,
							(nests || files) && styles.acted,
							props.current === id && sidebar.current,
							goes({ home: `doc:${id}`, project: null }) && styles.into,
						),
					})
					.ref(Row.at(id))
					// Enter on a doc opens it for writing: the caret goes to its title. With a modifier the
					// browser's own opening (a new tab) is left alone, and a click keeps focus where it is.
					// An arrow key, Home or End goes to another doc, when there is one that way
					.on(
						"keydown",
						(press) => {
							const { key, shift, meta, ctrl, alt } = press
							const plain = !shift && !meta && !ctrl && !alt
							if (nests && entry._tag === "Doc" && key === "Enter" && plain) {
								return DocsSidebarMessage.EnteredDoc({ id })
							}
							if (!ListNavigation.isKey(press)) {
								return undefined
							}
							const to = ListNavigation.target(key, {
								at: order.indexOf(id),
								last: order.length - 1,
								loop: "none",
							})
							const next = to === undefined ? undefined : order[to]
							return next === undefined || next === id
								? undefined
								: DocsSidebarMessage.MovedTo({ id: next })
						},
						{ preventDefault: true },
					)
					.children(
						entry._tag === "Table"
							? sidebarIcon(h, "grid")
							: nests
								? h.span.attrs(sx(styles.icon, sidebar.icon)).children(EntryIcon(h, entry))
								: sidebarIcon(h, kind.icon),
						h.span.attrs(sx(styles.title)).children(title),
						// not part of the row's name: a row is found and spoken by its title alone
						h.span
							.attrs({ "aria-hidden": "true", ...sx(styles.when) })
							.children(ago(updatedAt, now)),
					)
			)
		}
		const row = (shown: Shown) => {
			const { level } = shown
			if (shown._tag === "NoneInside") {
				return h.div
					.key(`none:${shown.doc.id}`)
					.attrs(sx(styles.none, NONE_AT[level] ?? noneAt.l4))
					.children("No docs inside")
			}
			if (shown._tag === "Table") {
				return h.div
					.key(shown.table.id)
					.attrs({ ...dragSortAttrs.into(shown.table.id), ...sx(styles.branch) })
					.children(link(shown, level))
			}
			const { doc } = shown
			return nests
				? h.div
						.key(doc.id)
						.attrs({
							...dragSortAttrs.item(doc.id),
							...dragSortAttrs.into(doc.id),
							"data-drop": goes({ home: `doc:${doc.id}`, project: null }) ? "inside" : undefined,
							...sx(styles.branch, docBranch),
						})
						.children(
							link(shown, level),
							h.button
								.attrs({
									type: "button",
									"aria-label": `${shut(doc) ? "Unfold" : "Fold"} ${doc.title}`,
									"aria-expanded": shut(doc) ? "false" : "true",
									...sx(styles.fold, FOLD_AT[level] ?? foldAt.l4),
								})
								.on(
									"click",
									inside(doc)
										? DocsSidebarMessage.ToggledFold({ id: doc.id, fold: !shut(doc) })
										: DocsSidebarMessage.ToggledNone({ id: doc.id }),
								)
								.children(
									h.span
										.attrs(sx(styles.chevron, shut(doc) && styles.folded))
										.children(FrameIcon(h, "chevronDown", 14)),
								),
							!lookingOf(h) &&
								h.div.attrs(sx(styles.actions)).children(
									DocRowActions(h, {
										key: `actions:${doc.id}`,
										props: {
											id: doc.id,
											title: doc.title,
											home: doc.home,
											holds: level + 1 < DEPTH,
										},
										onEmit: {
											AskedNewInside: () => DocsSidebarMessage.AskedNewInside({ id: doc.id }),
											AskedCopyLink: () =>
												DocsSidebarMessage.AskedCopyLink({ id: doc.id, title: doc.title }),
											AskedArchive: () =>
												DocsSidebarMessage.AskedArchive({ id: doc.id, title: doc.title }),
											Renamed: ({ to }) =>
												DocsSidebarMessage.Renamed({ id: doc.id, was: doc.title, to }),
											Placed: ({ home }) => DocsSidebarMessage.Placed({ id: doc.id, home }),
											LetGo: () => DocsSidebarMessage.MovedTo({ id: doc.id }),
										},
									}),
								),
						)
				: files
					? h.div
							.key(doc.id)
							.attrs(sx(styles.branch, docBranch))
							.children(
								link(shown, level),
								!lookingOf(h) &&
									h.div.attrs(sx(styles.actions)).children(
										FileRowActions(h, {
											key: `actions:${doc.id}`,
											props: { id: doc.id, title: doc.title, noun: props.kind },
											onEmit: (event) =>
												FileRowActionsEvents.match(event, {
													AskedDuplicate: () => DocsSidebarMessage.AskedDuplicate({ id: doc.id }),
													AskedArchive: () =>
														DocsSidebarMessage.AskedArchive({ id: doc.id, title: doc.title }),
												}),
										}),
									),
							)
					: link(shown, level).key(doc.id)
		}
		const nav = h.nav.attrs({
			"aria-label": kind.heading,
			...dragSortAttrs.outerScroll,
			...sx(styles.root),
		})
		return (nests ? nav.onMount(DocRowDrag({})) : nav).children(
			props.bare !== true && sidebarHeading(h, kind.heading),
			"create" in kind
				? !lookingOf(h) &&
						h.button
							.attrs({ type: "button", "data-opens-page": "", ...sx(sidebar.link, indent.l0) })
							.on("click", DocsSidebarMessage.ClickedNew())
							.children(sidebarIcon(h, "plus"), kind.create)
				: NewEntry(h, {
						key: "new",
						props: { look: "row" },
						onEmit: {
							ChoseDoc: () => DocsSidebarMessage.ClickedNew(),
							ChoseTable: () => DocsSidebarMessage.ClickedNewTable(),
						},
					}),
			model.error !== null &&
				InlineNotice(h, { tone: "danger", text: model.error, style: styles.error }),
			failedRead(h, kind.failed, h.queries.docs) ??
				(nests ? failedRead(h, "the tables", h.queries.tables) : null),
			// with none yet, its New row above is all it holds: a sidebar holds rows, not sentences
			loose.length > 0 && level(null, loose),
			sections.map(({ project, rows }) =>
				h.section
					.key(project.id)
					.attrs({ "aria-label": project.title, ...sx(sidebar.group) })
					.children(
						h.h3.attrs(sx(sidebar.groupName)).children(project.title),
						level(project.id, rows),
					),
			),
			archivedShelf(h, {
				shelf: model.archived,
				onToggle: DocsSidebarMessage.ToggledArchived(),
				rows: archived.map((shelved) => ({
					id: shelved.id,
					title: shelved.title,
					href: shelved.href,
					current: props.current === shelved.id,
					mark: sidebarIcon(h, shelved.icon),
				})),
			}),
		)
	},
})

/** The list, with the clipboard Copy link uses. */
export const DocsSidebar = DocsSidebarShown.pipe(Component.provide(CopyText.layer))
