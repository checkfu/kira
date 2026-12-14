import type { DocListed } from "@kira/board/Docs"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { ListNavigation } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import {
	CreateDoc,
	CreateTable,
	Docs,
	failureText,
	liveProjectsOf,
	Projects,
	TablesOf,
	UNTITLED,
	UNTITLED_TABLE,
} from "./Kira.ts"
import { ago } from "./Dates.ts"
import { failedRead } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { docsAbove } from "./doc/Above.ts"
import { docBranch } from "./docBranch.stylex.ts"
import { AppRoute, designHref, docHref, tableHref, whiteboardHref } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { OpenedByKey } from "./doc/OpenedByKey.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sidebar, sidebarHeading, sidebarIcon } from "./Sidebar.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"

// Docs' sidebar: every doc at the top, with the docs inside each under it, and a way to
// start one. Docs on an issue are listed on their issue. A doc with docs inside folds them away
// from a chevron in its icon's place, there while the row is pointed at, or always on a touch
// screen. Opening a doc inside a fold made from another page opens the fold, to show where it is.
//
// With focus on a doc, Down and Up go to the doc drawn below and above it, through folds that are
// open and on under each project's name, and Home and End to the first and the last. The first and
// the last doc leave the key they have no use for to the page, and so does any arrow held with
// another key.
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
		create: "New doc",
		none: "No docs yet.",
		failed: "the docs",
		icon: "doc",
		href: docHref,
		route: (id: string) => AppRoute.Doc({ params: { id } }),
	},
	design: {
		heading: "Designs",
		create: "New design",
		none: "No designs yet.",
		failed: "the designs",
		icon: "pencil",
		href: designHref,
		route: (id: string) => AppRoute.Design({ params: { id } }),
	},
	whiteboard: {
		heading: "Whiteboards",
		create: "New whiteboard",
		none: "No whiteboards yet.",
		failed: "the whiteboards",
		icon: "shapes",
		href: whiteboardHref,
		route: (id: string) => AppRoute.Whiteboard({ params: { id } }),
	},
} as const

/** The kinds this screen lists. */
const Listed = Schema.Literals(["doc", "design", "whiteboard"])

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2, minHeight: 0, overflow: "auto" },
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	// when it last changed, dim at the row's end: what tells one "Untitled" from the next
	when: { marginInlineStart: "auto", flexShrink: 0, fontSize: font.meta, color: color.faint },
	error: { margin: 0, paddingInline: 8, fontSize: text.base, color: color.danger },
	empty: { margin: 0, padding: 8, fontSize: text.base, color: color.muted, lineHeight: 1.5 },
	// a doc with docs inside: its row, and the chevron over its icon
	branch: { position: "relative", display: "flex", flexDirection: "column" },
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
		insetBlockStart: 4,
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
	// the archived list's name is the button that folds it: a group's name, pressable
	shelf: {
		gap: 4,
		width: "100%",
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		fontFamily: "inherit",
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
})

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

const DocsSidebarMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	ClickedNewTable: {},
	CreatedTable: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Navigated: {},
	/** Enter on a doc in the list: it opens with the caret in its title */
	EnteredDoc: { id: Schema.String },
	MarkedDoc: { id: Schema.String },
	/** an arrow key, Home or End on a doc: focus goes to the doc it leads to */
	MovedTo: { id: Schema.String },
	ToggledFold: { id: Schema.String, fold: Schema.Boolean },
	ToggledArchived: {},
})

/** The archived list at the foot: folded away, or open. */
const Shelf = Schema.Union([Schema.TaggedStruct("Shut", {}), Schema.TaggedStruct("Open", {})])
const SHUT: typeof Shelf.Type = { _tag: "Shut" }
const OPEN: typeof Shelf.Type = { _tag: "Open" }

/** A doc's row, by the doc's id: where the arrow keys put focus. */
const Row = Html.ref("DocsSidebar.doc", "a")

/** Marks the doc as opened by key. Going to it comes after, so its page finds the mark. */
const MarkOpened = Command.make(
	"DocsSidebar.MarkOpened",
	{ args: { id: Schema.String } },
	({ id }) =>
		Effect.gen(function* () {
			const opened = yield* OpenedByKey
			opened.mark(id)
			return DocsSidebarMessage.MarkedDoc({ id })
		}),
)

/** A doc as the list draws it: `level` is how many docs it is inside. */
interface Shown {
	readonly doc: DocListed
	readonly level: number
}

/** The docs under each place, oldest first: the order the board lists them in. */
export const docsUnder = (docs: ReadonlyArray<DocListed>) => {
	const under = new Map<string | null, Array<DocListed>>()
	for (const doc of docs) {
		const inside = under.get(doc.home) ?? []
		inside.push(doc)
		under.set(doc.home, inside)
	}
	return under
}

export const DocsSidebar = Html.component({
	name: "DocsSidebar",
	// its words in the reader's language, and the shell's shared time for "5m ago"
	reads: { locale: localeSource, now: nowSource },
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
		folded: Schema.Record(Schema.String, Schema.NullOr(Schema.String)),
		archived: Shelf,
	}),
	message: DocsSidebarMessage,
	queries: {
		docs: { query: Docs, args: ({ props }) => ({ filter: { kind: props.kind } }) },
		// the archived ones too: the list at the foot keeps those archived themselves
		all: { query: Docs, args: ({ props }) => ({ filter: { kind: props.kind, archived: true } }) },
		projects: { query: Projects, args: () => ({}) },
		tables: { query: TablesOf, args: () => ({}) },
		// the archived ones too: an archived table waits in the list at the foot, as a doc does
		allTables: { query: TablesOf, args: () => ({ archived: true }) },
	},
}).make({
	init: () => ({ error: null, folded: {}, archived: SHUT }),
	update: ($, message) =>
		DocsSidebarMessage.match(message, {
			ClickedNew: () =>
				$.evolve({ error: null }).run(
					CreateDoc.make({ doc: { kind: $.props.kind, title: UNTITLED } }).pipe(
						Command.match({
							onSuccess: (doc) => DocsSidebarMessage.Created({ id: doc.id, reason: null }),
							onFailure: (failure) =>
								DocsSidebarMessage.Created({ id: null, reason: failureText(failure) }),
						}),
					),
				),
			EnteredDoc: ({ id }) => $.run(MarkOpened.make({ id })),
			MarkedDoc: ({ id }) =>
				$.run(
					Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(
						Command.as(DocsSidebarMessage.Navigated()),
					),
				),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason })
					: $.run(
							Router.push(AppRoute, KINDS[$.props.kind].route(id)).pipe(
								Command.as(DocsSidebarMessage.Navigated()),
							),
						),
			ClickedNewTable: () =>
				$.evolve({ error: null }).run(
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
					? $.evolve({ error: reason })
					: $.run(
							Router.push(AppRoute, AppRoute.Table({ params: { id } })).pipe(
								Command.as(DocsSidebarMessage.Navigated()),
							),
						),
			MovedTo: ({ id }) => $.run(HtmlCommand.focus(Row.at(id), () => Component.noop)),
			Navigated: () => $.model,
			ToggledFold: ({ id, fold }) =>
				$.evolve({
					folded: ({ [id]: _, ...rest }) => (fold ? { ...rest, [id]: $.props.current } : rest),
				}),
			ToggledArchived: () =>
				$.evolve({ archived: (shelf) => (shelf._tag === "Shut" ? OPEN : SHUT) }),
		}),
	view: (h, model) => {
		const props = h.props
		const kind = KINDS[props.kind]
		const listed = Option.getOrElse(AsyncResult.value(h.queries.docs), () => [])
		// a design file or a whiteboard is listed flat, wherever it sits
		const docs = props.kind === "doc" ? listed : listed.map((doc) => ({ ...doc, home: null }))
		const under = docsUnder(docs)
		// a fold made from another page opens when the doc opened since is inside it
		const path = new Set(
			props.current === null ? [] : docsAbove(docs, props.current).map((d) => d.id),
		)
		const shut = (doc: DocListed) =>
			doc.id in model.folded && (!path.has(doc.id) || model.folded[doc.id] === props.current)
		const inside = (doc: DocListed) => (under.get(`doc:${doc.id}`) ?? []).length > 0
		// a doc and the docs shown inside it, each with how far in it sits
		const tree = (doc: DocListed, level: number): ReadonlyArray<Shown> => [
			{ doc, level },
			...(shut(doc) ? [] : (under.get(`doc:${doc.id}`) ?? [])).flatMap((inner) =>
				tree(inner, level + 1),
			),
		]
		// docs with no project first, then each project's; a doc on an issue shows on its issue
		// designs and whiteboards are flat lists: the one changed last is first. Docs keep the
		// order of their tree
		const tops =
			props.kind === "doc"
				? (under.get(null) ?? [])
				: (under.get(null) ?? []).toSorted(
						(a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : -1),
					)
		const now = nowOf(h)
		const loose = tops.filter((doc) => doc.project === null).flatMap((doc) => tree(doc, 0))
		const sections = liveProjectsOf(h.queries.projects)
			.map((project) => ({
				project,
				docs: tops.filter((doc) => doc.project === project.id).flatMap((doc) => tree(doc, 0)),
			}))
			.filter((section) => section.docs.length > 0)
		// the docs as they are drawn, top to bottom: what the arrow keys move through
		const order = [...loose, ...sections.flatMap((section) => section.docs)].map(
			({ doc }) => doc.id,
		)
		// archived themselves; those put away with one above them come back with it
		// each opens its page, which offers Restore; tables only beside docs, where they are listed
		const archived = [
			...Option.getOrElse(AsyncResult.value(h.queries.all), () => []).flatMap((doc) =>
				doc.archived
					? [{ id: doc.id, title: doc.title, href: kind.href(doc.id), icon: kind.icon }]
					: [],
			),
			...(props.kind === "doc"
				? Option.getOrElse(AsyncResult.value(h.queries.allTables), () => []).flatMap((table) =>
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
		const shelfOpen = model.archived._tag === "Open"
		const link = (doc: DocListed, level: number, branch: boolean) =>
			h.a
				.attrs({
					href: kind.href(doc.id),
					"aria-current": props.current === doc.id ? "page" : undefined,
					...sx(
						sidebar.link,
						INDENT[level] ?? indent.l4,
						props.current === doc.id && sidebar.current,
					),
				})
				.ref(Row.at(doc.id))
				// Enter on a doc opens it for writing: the caret goes to its title. With a modifier the
				// browser's own opening (a new tab) is left alone, and a click keeps focus where it is.
				// An arrow key, Home or End goes to another doc, when there is one that way
				.on(
					"keydown",
					(press) => {
						const { key, shift, meta, ctrl, alt } = press
						if (props.kind === "doc" && key === "Enter" && !shift && !meta && !ctrl && !alt) {
							return DocsSidebarMessage.EnteredDoc({ id: doc.id })
						}
						if (!ListNavigation.isKey(press)) {
							return undefined
						}
						const to = ListNavigation.target(key, {
							at: order.indexOf(doc.id),
							last: order.length - 1,
							loop: "none",
						})
						const id = to === undefined ? undefined : order[to]
						return id === undefined || id === doc.id
							? undefined
							: DocsSidebarMessage.MovedTo({ id })
					},
					{ preventDefault: true },
				)
				.children(
					branch
						? h.span.attrs(sx(styles.icon, sidebar.icon)).children(FrameIcon(h, kind.icon))
						: sidebarIcon(h, kind.icon),
					h.span.attrs(sx(styles.title)).children(doc.title),
					// not part of the row's name: a row is found and spoken by its title alone
					h.span
						.attrs({ "aria-hidden": "true", ...sx(styles.when) })
						.children(ago(doc.updatedAt, now)),
				)
		const row = ({ doc, level }: Shown) =>
			inside(doc)
				? h.div
						.key(doc.id)
						.attrs(sx(styles.branch, docBranch))
						.children(
							link(doc, level, true),
							h.button
								.attrs({
									type: "button",
									"aria-label": `${shut(doc) ? "Unfold" : "Fold"} ${doc.title}`,
									"aria-expanded": shut(doc) ? "false" : "true",
									...sx(styles.fold, FOLD_AT[level] ?? foldAt.l4),
								})
								.on("click", DocsSidebarMessage.ToggledFold({ id: doc.id, fold: !shut(doc) }))
								.children(
									h.span
										.attrs(sx(styles.chevron, shut(doc) && styles.folded))
										.children(FrameIcon(h, "chevronDown", 14)),
								),
						)
				: link(doc, level, false).key(doc.id)
		return h.nav.attrs({ "aria-label": kind.heading, ...sx(styles.root) }).children(
			props.bare !== true && sidebarHeading(h, kind.heading),
			h.button
				.attrs({ type: "button", ...sx(sidebar.link, indent.l0) })
				.on("click", DocsSidebarMessage.ClickedNew())
				.children(sidebarIcon(h, "plus"), kind.create),
			model.error !== null &&
				h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
			failedRead(h, kind.failed, h.queries.docs),
			tops.length === 0 && AsyncResult.isSuccess(h.queries.docs)
				? h.p.attrs(sx(styles.empty)).children(kind.none)
				: loose.map(row),
			sections.map(({ project, docs: inside }) =>
				h.section
					.key(project.id)
					.attrs({ "aria-label": project.title, ...sx(sidebar.group) })
					.children(h.h3.attrs(sx(sidebar.groupName)).children(project.title), inside.map(row)),
			),
			// tables sit beside docs: at the top of the workspace, each a page of rows
			props.kind === "doc" &&
				h.section
					.key("tables")
					.attrs({ "aria-label": "Tables", ...sx(sidebar.group) })
					.children(
						h.h3.attrs(sx(sidebar.groupName)).children("Tables"),
						Option.getOrElse(AsyncResult.value(h.queries.tables), () => []).flatMap((table) =>
							table.archived
								? []
								: [
										h.a
											.key(table.id)
											.attrs({
												href: tableHref(table.id),
												"aria-current": props.current === table.id ? "page" : undefined,
												...sx(
													sidebar.link,
													indent.l0,
													props.current === table.id && sidebar.current,
												),
											})
											.children(
												sidebarIcon(h, "grid"),
												h.span.attrs(sx(styles.title)).children(table.title),
												// as a doc's row: dim, and not part of the row's name
												h.span
													.attrs({ "aria-hidden": "true", ...sx(styles.when) })
													.children(ago(table.updatedAt, now)),
											),
									],
						),
						h.button
							.attrs({ type: "button", ...sx(sidebar.link, indent.l0) })
							.on("click", DocsSidebarMessage.ClickedNewTable())
							.children(sidebarIcon(h, "plus"), "New table"),
					),
			archived.length > 0 &&
				h.section
					.key("archived")
					.attrs({ "aria-label": "Archived", ...sx(sidebar.group) })
					.children(
						h.h3.attrs(sx(sidebar.headingWords)).children(
							h.button
								.attrs({
									type: "button",
									"aria-expanded": shelfOpen ? "true" : "false",
									...sx(sidebar.groupName, styles.shelf),
								})
								.on("click", DocsSidebarMessage.ToggledArchived())
								.children(
									"Archived",
									h.span
										.attrs(sx(styles.chevron, !shelfOpen && styles.folded))
										.children(FrameIcon(h, "chevronDown", 14)),
								),
						),
						shelfOpen &&
							archived.map((shelved) =>
								h.a
									.key(shelved.id)
									.attrs({
										href: shelved.href,
										"aria-current": props.current === shelved.id ? "page" : undefined,
										...sx(sidebar.link, indent.l0, props.current === shelved.id && sidebar.current),
									})
									.children(
										sidebarIcon(h, shelved.icon),
										h.span.attrs(sx(styles.title)).children(shelved.title),
									),
							),
					),
		)
	},
})
