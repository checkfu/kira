import type { DocListed } from "@kira/board/Docs"
import { Command, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Making } from "./Making.ts"
import { AsyncResult } from "effect/reactivity"
import { CreateDoc, Docs, failureText, UNTITLED } from "./Kira.ts"
import { QuietAction, quiet } from "./QuietRow.ts"
import { AppRoute, docHref } from "./routes.ts"
import { text } from "./text.stylex.ts"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The docs on an issue, the docs inside a doc, or a project's docs at the top: each a link to its
// page, and a way to start one there.

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 2 },
	heading: {
		margin: 0,
		marginBlockEnd: 4,
		fontSize: text.base,
		fontWeight: 500,
		color: color.fg,
	},
	row: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		height: 28,
		marginInline: -8,
		paddingInline: 8,
		borderRadius: 6,
		borderWidth: 0,
		color: color.fg,
		fontFamily: "inherit",
		fontSize: text.base,
		textAlign: "start",
		textDecoration: "none",
		cursor: "pointer",
		backgroundColor: { default: "transparent", ":hover": color.hover },
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	add: { color: color.muted },
	title: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	error: { margin: 0, fontSize: text.base, color: color.danger },
})

const DocsOnMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Navigated: {},
})

/** The docs that sit right on this issue or inside this doc, or at the top of this project. */
export const docsOn = (
	docs: ReadonlyArray<DocListed>,
	homeType: "issue" | "doc" | "project",
	home: string,
): ReadonlyArray<DocListed> =>
	docs.filter((doc) =>
		homeType === "project"
			? doc.home === null && doc.project === home
			: doc.home === `${homeType}:${home}`,
	)

export const DocsOn = Html.component({
	name: "DocsOn",
	props: Schema.Struct({
		homeType: Schema.Literals(["issue", "doc", "project"]),
		home: Schema.String,
		/** an archived record takes no new doc */
		readOnly: Schema.Boolean,
		/** in a row of small controls until it holds a doc */
		quiet: Schema.optional(Schema.Boolean),
	}),
	// a doc on its way: a second press makes nothing
	model: Schema.Struct({ error: Schema.NullOr(Schema.String), making: Making }),
	message: DocsOnMessage,
	queries: { docs: { query: Docs, args: () => ({ filter: {} }) } },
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
							Router.push(AppRoute, AppRoute.Doc({ params: { id } })).pipe(
								Command.as(DocsOnMessage.Navigated()),
							),
						),
			Navigated: () => $.model,
		}),
	view: (h, model) => {
		const docs = docsOn(
			Option.getOrElse(AsyncResult.value(h.queries.docs), (): ReadonlyArray<DocListed> => []),
			h.props.homeType,
			h.props.home,
		)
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
					model.error !== null &&
						h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
				)
		}
		return h.section
			.attrs({ "aria-label": "Docs", ...sx(styles.root, h.props.quiet === true && quiet.full) })
			.children(
				h.h3.attrs(sx(styles.heading)).children("Docs"),
				docs.map((doc) =>
					h.a
						.key(doc.id)
						.attrs({ href: docHref(doc.id), ...sx(styles.row) })
						.children(FrameIcon(h, "doc"), h.span.attrs(sx(styles.title)).children(doc.title)),
				),
				!h.props.readOnly &&
					h.button
						.attrs({ type: "button", ...sx(styles.row, styles.add) })
						.on("click", DocsOnMessage.ClickedNew())
						.children(FrameIcon(h, "plus"), "New doc"),
				model.error !== null &&
					h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
			)
	},
})
