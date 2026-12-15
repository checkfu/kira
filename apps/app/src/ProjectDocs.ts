import type { DocListed } from "@kira/board/Docs"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Making } from "./Making.ts"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import type { DataTable } from "@kira/board/DataTables"
import { entriesOf, entriesUnder, factsOf } from "./doc/Entries.ts"
import type { Entry } from "./doc/Entries.ts"
import { NewEntry } from "./NewEntry.ts"
import {
	CreateDoc,
	CreateTable,
	Docs,
	failureText,
	IssueCounts,
	ProjectGet,
	TablesOf,
	totalOf,
	UNTITLED,
	UNTITLED_TABLE,
} from "./Kira.ts"
import { failedRead, NotLoaded } from "./NotLoaded.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { SkeletonList } from "./ui/uicontext/components/Skeleton.ts"
import { ProjectTabs } from "./ProjectTabs.ts"
import { ProjectActions } from "./ProjectActions.ts"
import { AppRoute, docHref, tableHref } from "./routes.ts"
import { FrameIcon, Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"

// A project's docs: every doc at its top, with the docs inside each under it, the way Docs'
// sidebar shows them under the project, the tables that name the project among them, and one New
// for both.

const styles = stylex.create({
	body: { display: "flex", flexDirection: "column", gap: 12, padding: 32 },
	bar: { display: "flex", justifyContent: "flex-end", gap: 4 },
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: density.field,
		paddingInlineEnd: 8,
		borderRadius: 6,
		color: color.fg,
		fontSize: font.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	error: { margin: 0, color: color.danger, fontSize: font.base },
})

/** A doc sits further in for each doc it is inside: five levels at most. */
const indent = stylex.create({
	l0: { paddingInlineStart: 8 },
	l1: { paddingInlineStart: 30 },
	l2: { paddingInlineStart: 52 },
	l3: { paddingInlineStart: 74 },
	l4: { paddingInlineStart: 96 },
})
const INDENT = [indent.l0, indent.l1, indent.l2, indent.l3, indent.l4]

const ProjectDocsMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	ClickedNewTable: {},
	CreatedTable: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Navigated: {},
})

/** Each doc and table of a project in the order it is drawn, with how far in it sits. */
export const projectTree = (
	docs: ReadonlyArray<DocListed>,
	tables: ReadonlyArray<DataTable> = [],
) => {
	const under = entriesUnder(entriesOf(docs, tables))
	const walk = (
		home: string | null,
		level: number,
	): ReadonlyArray<{ readonly entry: Entry; readonly level: number }> =>
		(under.get(home) ?? []).flatMap((entry) => [
			{ entry, level },
			...(entry._tag === "Doc" ? walk(`doc:${entry.doc.id}`, level + 1) : []),
		])
	return walk(null, 0)
}

export const ProjectDocs = Html.component({
	name: "ProjectDocs",
	props: Schema.Struct({ id: Schema.String }),
	// a doc or a table on its way: a second press makes nothing
	model: Schema.Struct({ error: Schema.NullOr(Schema.String), making: Making }),
	message: ProjectDocsMessage,
	queries: {
		detail: { query: ProjectGet, args: ({ props }) => ({ id: props.id }) },
		counts: { query: IssueCounts, args: ({ props }) => ({ filter: { project: props.id } }) },
		docs: { query: Docs, args: ({ props }) => ({ filter: { project: props.id } }) },
		// every live one: those in this project's docs name no project of their own
		tables: { query: TablesOf, args: () => ({ inDocs: true }) },
	},
}).make({
	init: () => ({ error: null, making: "ready" as const }),
	update: ($, message) =>
		ProjectDocsMessage.match(message, {
			ClickedNew: () =>
				$.model.making === "making"
					? $.model
					: $.evolve({ error: null, making: "making" }).run(
							CreateDoc.make({ doc: { title: UNTITLED, project: $.props.id } }).pipe(
								Command.match({
									onSuccess: (doc) => ProjectDocsMessage.Created({ id: doc.id, reason: null }),
									onFailure: (failure) =>
										ProjectDocsMessage.Created({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason, making: "ready" })
					: $.evolve({ making: "ready" }).run(
							Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(
								Command.as(ProjectDocsMessage.Navigated()),
							),
						),
			ClickedNewTable: () =>
				$.model.making === "making"
					? $.model
					: $.evolve({ error: null, making: "making" }).run(
							CreateTable.make({ title: UNTITLED_TABLE, project: $.props.id }).pipe(
								Command.match({
									onSuccess: (id) => ProjectDocsMessage.CreatedTable({ id, reason: null }),
									onFailure: (failure) =>
										ProjectDocsMessage.CreatedTable({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			CreatedTable: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason, making: "ready" })
					: $.evolve({ making: "ready" }).run(
							Router.push(AppRoute, AppRoute.Table({ params: { id } })).pipe(
								Command.as(ProjectDocsMessage.Navigated()),
							),
						),
			Navigated: () => $.model,
		}),
	head: ({ queries }) => [
		Head.title(
			`Docs · ${Option.match(AsyncResult.value(queries.detail), {
				onNone: () => "Project",
				onSome: (detail) => detail.project.title,
			})}`,
		),
	],
	view: (h, model) => {
		const detail = Option.getOrUndefined(AsyncResult.value(h.queries.detail))
		const tree = projectTree(
			Option.getOrElse(AsyncResult.value(h.queries.docs), (): ReadonlyArray<DocListed> => []),
			// one in a doc is drawn under its doc, when that is in the project
			Option.getOrElse(AsyncResult.value(h.queries.tables), () => []).filter(
				(table) => table.home !== null || table.project === h.props.id,
			),
		)
		return Page(
			h,
			{
				// the project's own actions, as on its other tabs
				...(detail === undefined
					? {}
					: {
							beside: ProjectActions(h, {
								key: `beside:${detail.project.id}`,
								props: {
									id: detail.project.id,
									title: detail.project.title,
									archived: detail.project.archived,
									part: "start",
								},
							}),
							actions: ProjectActions(h, {
								key: `actions:${detail.project.id}`,
								props: {
									id: detail.project.id,
									title: detail.project.title,
									archived: detail.project.archived,
									part: "end",
								},
							}),
						}),
				trail: [
					{ label: "Projects", href: AppRoute.print(AppRoute.Projects()) },
					{ label: detail?.project.title ?? "Project" },
				],
			},
			ProjectTabs(h, h.props.id, "docs", totalOf(h.queries.counts) ?? 0),
			PageColumn(
				h,
				{ width: "narrow", style: styles.body },
				!(detail?.project.archived ?? false) &&
					h.div.attrs(sx(styles.bar)).children(
						NewEntry(h, {
							key: "new",
							props: { look: "header" },
							onEmit: {
								ChoseDoc: () => ProjectDocsMessage.ClickedNew(),
								ChoseTable: () => ProjectDocsMessage.ClickedNewTable(),
							},
						}),
					),
				model.error !== null &&
					h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
				!AsyncResult.isFailure(h.queries.docs) && failedRead(h, "the tables", h.queries.tables),
				AsyncResult.isFailure(h.queries.docs)
					? NotLoaded(h, { key: "not-loaded", props: { what: "the docs" } })
					: tree.length === 0
						? AsyncResult.isInitial(h.queries.docs) || AsyncResult.isInitial(h.queries.tables)
							? SkeletonList(h, { label: "Loading the docs", shape: "rows", count: 4 })
							: AsyncResult.isSuccess(h.queries.docs) &&
								AsyncResult.isSuccess(h.queries.tables) &&
								EmptyState(h, {
									title: "No docs in this project yet",
									hint: "A doc written here is kept with the project.",
									density: "compact",
								})
						: h.ul.attrs({ "aria-label": "Docs", ...sx(styles.list) }).children(
								tree.map(({ entry, level }) => {
									const { id, title } = factsOf(entry)
									return h.li.key(id).children(
										h.a
											.attrs({
												href: entry._tag === "Doc" ? docHref(id) : tableHref(id),
												...sx(styles.row, INDENT[level] ?? indent.l4),
											})
											.children(
												FrameIcon(h, entry._tag === "Doc" ? "doc" : "grid"),
												h.span.attrs(sx(styles.title)).children(title),
											),
									)
								}),
							),
			),
		)
	},
})
