import type { DataTable } from "@kira/board/DataTables"
import type { DocListed } from "@kira/board/Docs"
import { entriesOf, factsOf } from "./doc/Entries.ts"
import { EntryIcon } from "./doc/Icon.ts"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Making } from "./Making.ts"
import type { AsyncResult } from "effect/reactivity"
import { CreateDoc, Docs, failureText, TablesOf, UNTITLED } from "./Kira.ts"
import { QuietAction, quiet } from "./QuietRow.ts"
import { AppRoute, fileHref, tableHref } from "./routes.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "./StillOpen.ts"

// The docs on an issue or a row of a table, the docs inside a doc, or a project's docs at the top: each a link to its
// page, and a way to start one there. Inside a doc they are part of its body, under its text, with
// the tables in it among them, and nothing is drawn while there are none: the doc's own menu and
// its row in the sidebar start the first.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2 },
	heading: {
		margin: 0,
		marginBlockEnd: 4,
		fontSize: font.base,
		fontWeight: 500,
		color: color.fg,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: density.navRow,
		marginInline: -8,
		paddingInline: 8,
		borderRadius: 6,
		borderWidth: 0,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: font.base,
		textAlign: "start",
		textDecoration: "none",
		cursor: "pointer",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	// in a doc's body, a link is as large as the text above it
	inBody: { minHeight: density.field, height: "auto", fontSize: font.prose },
	// as wide as its icon and words, as the other adders are: a click beside it is not a new doc
	add: { color: color.muted, width: "fit-content" },
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

const DocsOnMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
})

/** What a list read holds, or nothing while it is on its way. */
const read = (listed: AsyncResult.AsyncResult<ReadonlyArray<DocListed>, unknown>) =>
	Option.getOrElse(stillOpen(listed), (): ReadonlyArray<DocListed> => [])

/** What docs are listed on. */
const DocsHome = Schema.Literals(["issue", "row", "doc", "project"])
type DocsHome = typeof DocsHome.Type

/** The docs that sit right on this issue or row, or inside this doc, or at the top of this project. */
const docsOn = (
	docs: ReadonlyArray<DocListed>,
	homeType: DocsHome,
	home: string,
): ReadonlyArray<DocListed> =>
	docs.filter((doc) =>
		homeType === "project"
			? doc.home === null && doc.project === home
			: doc.home === `${homeType}:${home}`,
	)

/** Whether a table sits right inside this doc, or at the top of this project. */
const tableOn = (table: DataTable, homeType: DocsHome, home: string): boolean => {
	switch (homeType) {
		case "doc":
			return table.home === `doc:${home}`
		case "project":
			return table.home === null && table.project === home
		case "issue":
		case "row":
			return false
	}
}

/** Which row's docs to read, for docs on one. */
const rowOf = (props: {
	readonly homeType: DocsHome
	readonly home: string
	readonly row?: string | null | undefined
}) => {
	const row = props.homeType === "row" ? props.home : props.row
	return row === null || row === undefined ? {} : { row }
}

export const DocsOn = Html.component({
	name: "DocsOn",
	props: Schema.Struct({
		homeType: DocsHome,
		home: Schema.String,
		/** the row of a table a doc is on: its docs are in no list that does not name it */
		row: Schema.optional(Schema.NullOr(Schema.String)),
		/** an archived record takes no new doc */
		readOnly: Schema.Boolean,
		/** in a row of small controls until it holds a doc */
		quiet: Schema.optional(Schema.Boolean),
		/** the docs and tables its text already shows on a line of their own: not listed again */
		shown: Schema.optional(Schema.Array(Schema.String)),
	}),
	// a doc on its way: a second press makes nothing
	model: Schema.Struct({ error: Schema.NullOr(Schema.String), making: Making }),
	message: DocsOnMessage,
	queries: {
		docs: { query: Docs, args: ({ props }) => ({ filter: rowOf(props) }) },
		// a list is of one kind: whiteboards and designs kept here are read on their own
		whiteboards: {
			query: Docs,
			args: ({ props }) => ({ filter: { ...rowOf(props), kind: "whiteboard" as const } }),
		},
		designs: {
			query: Docs,
			args: ({ props }) => ({ filter: { ...rowOf(props), kind: "design" as const } }),
		},
		// a doc and a project hold tables, an issue and a row none
		tables: {
			query: TablesOf,
			args: ({ props }) => {
				switch (props.homeType) {
					case "doc":
						return { inDocs: true }
					case "project":
						return { project: props.home }
					case "issue":
					case "row":
						return undefined
				}
			},
		},
	},
}).make({
	init: () => ({ error: null, making: "ready" as const }),
	update: ($, message) =>
		DocsOnMessage.match(message, {
			ClickedNew: () =>
				$.model.making === "making"
					? $.model
					: $.evolve({ error: null, making: "making" }).run(
							CreateDoc.make({
								doc: {
									title: UNTITLED,
									...($.props.homeType === "project"
										? { project: $.props.home }
										: { home: `${$.props.homeType}:${$.props.home}` }),
								},
							}).pipe(
								Command.match({
									onSuccess: (doc) => DocsOnMessage.Created({ id: doc.id, reason: null }),
									onFailure: (failure) =>
										DocsOnMessage.Created({ id: null, reason: failureText(failure) }),
								}),
							),
						),
			Created: ({ id, reason }) =>
				id === null
					? $.evolve({ error: reason, making: "ready" })
					: $.evolve({ making: "ready" }).run(
							Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(Command.asNoop),
						),
		}),
	view: (h, model) => {
		const docs = docsOn(
			[...read(h.queries.docs), ...read(h.queries.whiteboards), ...read(h.queries.designs)],
			h.props.homeType,
			h.props.home,
		)
		const inBody = h.props.homeType === "doc"
		const entries = entriesOf(
			docs,
			Option.getOrElse(stillOpen(h.queries.tables), (): ReadonlyArray<DataTable> => []).filter(
				(table) => tableOn(table, h.props.homeType, h.props.home),
			),
		).filter((entry) => h.props.shown?.includes(factsOf(entry).id) !== true)
		if (inBody && entries.length === 0) {
			return h.span.attrs({ hidden: "" })
		}
		if (h.props.quiet === true && docs.length === 0) {
			// nothing here yet: the one control that starts a doc
			return h.section
				.attrs({ "aria-label": "Docs", ...sx(quiet.small) })
				.children(
					!h.props.readOnly &&
						QuietAction(h, { label: "New doc", icon: "doc" }).on(
							"click",
							DocsOnMessage.ClickedNew(),
						),
					model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				)
		}
		return h.section
			.attrs({ "aria-label": "Docs", ...sx(styles.root, h.props.quiet === true && quiet.full) })
			.children(
				!inBody && h.h3.attrs(sx(styles.heading)).children("Docs"),
				entries.map((entry) => {
					const { id, title } = factsOf(entry)
					return h.a
						.key(id)
						.attrs({
							href: entry._tag === "Doc" ? fileHref(entry.doc.kind, id) : tableHref(id),
							...sx(styles.row, inBody && styles.inBody),
						})
						.children(EntryIcon(h, entry), h.span.attrs(sx(styles.title)).children(title))
				}),
				!h.props.readOnly &&
					h.button
						.attrs({ type: "button", ...sx(styles.row, styles.add) })
						.on("click", DocsOnMessage.ClickedNew())
						.children(FrameIcon(h, "plus"), "New doc"),
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
			)
	},
})
