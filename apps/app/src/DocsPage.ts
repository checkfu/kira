import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Making } from "./Making.ts"
import { AsyncResult } from "effect/reactivity"
import { DocsSidebar } from "./DocsSidebar.ts"
import { CreateDoc, Docs, failureText, UNTITLED } from "./Kira.ts"
import { failedRead } from "./NotLoaded.ts"
import { AppRoute } from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// the shell at a phone's width: the sidebar is behind a button, not beside the page
const PHONE = "@container shell (max-width: 639px)"

const styles = stylex.create({
	phoneOnly: { display: { default: "none", [PHONE]: "block" } },
	wideOnly: { display: { default: "block", [PHONE]: "none" } },
})

const DocsPageMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Went: {},
})

/**
 * What a wide page with some to pick says under its title: true whether the sidebar is shown or
 * hidden, since the page cannot tell which (the frame keeps that), with the key that shows it.
 */
const PICK_HINT =
	"Pick one from the sidebar, or start a new one. ⌘B shows the sidebar when it is hidden."

/** What differs between docs and design files: the words, the picture, and where a new one opens. */
const KINDS = {
	doc: {
		heading: "Docs",
		create: "New doc",
		none: "No docs yet",
		pick: "Pick a doc",
		failed: "the docs",
		noneHint:
			"Write a spec, a plan or notes. A doc can sit on its own, in a project or on an issue. Tables are here too: New table in the sidebar.",
		art: "docs",
		route: (id: string) => AppRoute.Doc({ params: { id } }),
	},
	design: {
		heading: "Designs",
		create: "New design",
		none: "No designs yet",
		pick: "Pick a design",
		failed: "the designs",
		noneHint:
			"Draw a screen on a canvas whose layers are real HTML and CSS. A design can sit on its own, in a project or on an issue.",
		art: "canvas",
		route: (id: string) => AppRoute.Design({ params: { id } }),
	},
	whiteboard: {
		heading: "Whiteboards",
		create: "New whiteboard",
		none: "No whiteboards yet",
		pick: "Pick a whiteboard",
		failed: "the whiteboards",
		noneHint:
			"Sketch an idea by hand: shapes, arrows, notes and a pen. A whiteboard can sit on its own, in a project or on an issue.",
		art: "board",
		route: (id: string) => AppRoute.Whiteboard({ params: { id } }),
	},
} as const

/** The kinds this screen lists. */
const Listed = Schema.Literals(["doc", "design", "whiteboard"])

/** Docs (or design files) with none open: where to start. With none yet it says so, and starts the first. */
export const DocsPage = Html.component({
	name: "DocsPage",
	reads: { locale: localeSource },
	props: Schema.Struct({ kind: Listed }),
	// a doc on its way: a second press makes nothing
	model: Schema.Struct({ error: Schema.NullOr(Schema.String), making: Making }),
	message: DocsPageMessage,
	queries: { docs: { query: Docs, args: ({ props }) => ({ filter: { kind: props.kind } }) } },
}).make({
	init: () => ({ error: null, making: "ready" as const }),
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
							Router.push(AppRoute, KINDS[$.props.kind].route(id)).pipe(
								Command.as(DocsPageMessage.Went()),
							),
						),
			Went: () => $.model,
		}),
	head: ({ props }) => [Head.title(KINDS[props.kind].heading)],
	view: (h, model) => {
		const kind = KINDS[h.props.kind]
		const docs = Option.getOrUndefined(AsyncResult.value(h.queries.docs))
		// archived docs are not in the sidebar: with only those, there is still none to pick
		const none = docs !== undefined && !docs.some((doc) => !doc.archived)
		const words = EmptyState(h, {
			title: none ? kind.none : kind.pick,
			hint: none ? kind.noneHint : PICK_HINT,
			art: kind.art,
			density: "comfortable",
			placement: "page",
			// with some already, too: a page's own start, beside its words
			actions: Button(h, { size: "sm" })
				.on("click", DocsPageMessage.ClickedNew())
				.children(kind.create),
		})
		return Page(
			h,
			{ trail: [{ label: kind.heading }] },
			PageColumn(
				h,
				{ width: "reading" },
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				failedRead(h, kind.failed, h.queries.docs),
				// with none, the empty words and New are the page at every width. With some to pick, a wide
				// page's sidebar is beside it and lists them; a phone's sidebar is put away, so the page
				// draws that same list itself, with its New button, and the words naming the sidebar are a
				// wide page's
				docs !== undefined &&
					(none
						? words
						: [
								h.div
									.key("phone")
									.attrs(sx(styles.phoneOnly))
									.children(
										DocsSidebar(h, {
											key: "docs-on-page",
											props: { kind: h.props.kind, current: null, bare: true },
										}),
									),
								h.div
									.key("wide")
									.attrs({ "data-testid": "docs-pick", ...sx(styles.wideOnly) })
									.children(words),
							]),
			),
		)
	},
})
