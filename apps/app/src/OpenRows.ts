import type { RowOpen } from "@kira/board/DataTables"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { RowsOpenOf } from "./Kira.ts"
import { rowHref } from "./routes.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, density, font } from "./ui/uicontext/components/tokens.stylex.ts"

// A person's open rows, under their issues: rows of any table assigned to them whose status is
// still to do or doing, so open work is one place whether it is an issue or a row. Nothing shows
// when they have none.

const styles = stylex.create({
	section: {
		display: "flex",
		flexDirection: "column",
		flexShrink: 0,
		maxBlockSize: 240,
		overflowY: "auto",
		borderBlockStart: `1px solid ${color.line}`,
		paddingBlock: 8,
	},
	heading: {
		margin: 0,
		paddingInline: 24,
		paddingBlock: 4,
		fontSize: font.meta,
		fontWeight: 500,
		color: color.muted,
	},
	list: { margin: 0, padding: 0, listStyle: "none" },
	row: {
		display: "flex",
		alignItems: "center",
		gap: 12,
		height: density.row,
		paddingInline: 24,
		color: color.fg,
		fontSize: font.sm,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	name: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	meta: { flexShrink: 0, color: color.muted, fontSize: font.meta },
})

/** A row's name as listed: its first text cell, else its table's name. */
export const openRowName = (row: RowOpen) =>
	row.name === "" ? `A row of ${row.tableTitle}` : row.name

export const OpenRows = Html.component({
	name: "OpenRows",
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: { rows: { query: RowsOpenOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const rows = Option.getOrElse(
			AsyncResult.value(h.queries.rows),
			(): ReadonlyArray<RowOpen> => [],
		)
		return rows.length === 0
			? h.div.attrs({ hidden: "" })
			: h.section
					.attrs({ "aria-labelledby": "open-rows", ...sx(styles.section) })
					.children(
						h.h2
							.attrs({ id: "open-rows", ...sx(styles.heading) })
							.children(`Rows · ${rows.length}`),
						h.ul
							.attrs(sx(styles.list))
							.children(
								rows.map((row) =>
									h.li
										.key(row.id)
										.children(
											h.a
												.attrs({ href: rowHref(row.id), ...sx(styles.row) })
												.children(
													h.span.attrs(sx(styles.name)).children(openRowName(row)),
													h.span.attrs(sx(styles.meta)).children(row.status),
													h.span.attrs(sx(styles.meta)).children(row.tableTitle),
												),
										),
								),
							),
					)
	},
})
