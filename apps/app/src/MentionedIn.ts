import type { DocListed } from "@kira/board/Docs"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Docs } from "./Kira.ts"
import { quiet } from "./QuietRow.ts"
import { docHref } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The docs that name an issue in their text: each a link to its page. It asks on its own, so the
// issue does not wait for it, and it is not there at all while no doc names the issue.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2 },
	heading: { margin: 0, marginBlockEnd: 4, fontSize: text.base, fontWeight: 500, color: color.fg },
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
		height: 28,
		marginInline: -8,
		paddingInline: 8,
		borderRadius: 6,
		color: color.fg,
		fontSize: text.base,
		textDecoration: "none",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
})

export const MentionedIn = Html.component({
	name: "MentionedIn",
	props: Schema.Struct({
		/** the issue's number: the docs are those that name its key */
		number: Schema.Int,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		docs: { query: Docs, args: ({ props }) => ({ filter: { mentions: props.number } }) },
	},
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const docs = Option.getOrElse(
			AsyncResult.value(h.queries.docs),
			(): ReadonlyArray<DocListed> => [],
		)
		if (docs.length === 0) {
			return h.span.attrs({ hidden: "" })
		}
		return h.section
			.attrs({ "aria-label": "Mentioned in", ...sx(styles.root, quiet.full) })
			.children(
				h.h3.attrs(sx(styles.heading)).children("Mentioned in"),
				h.ul
					.attrs(sx(styles.list))
					.children(
						docs.map((doc) =>
							h.li
								.key(doc.id)
								.children(
									h.a
										.attrs({ href: docHref(doc.id), ...sx(styles.row) })
										.children(
											FrameIcon(h, "doc"),
											h.span.attrs(sx(styles.title)).children(doc.title),
										),
								),
						),
					),
			)
	},
})
