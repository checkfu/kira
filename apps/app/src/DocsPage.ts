import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { CreateDoc, Docs, failureText, UNTITLED } from "./Kira.ts"
import { failedRead } from "./NotLoaded.ts"
import { AppRoute } from "./routes.ts"
import { Page, PageColumn } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

const DocsPageMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	Created: { id: Schema.NullOr(Schema.String), reason: Schema.NullOr(Schema.String) },
	Went: {},
})

/** What differs between docs and design files: the words, the picture, and where a new one opens. */
const KINDS = {
	doc: {
		heading: "Docs",
		create: "New doc",
		none: "No docs yet",
		pick: "Pick a doc",
		failed: "the docs",
		noneHint:
			"Write a spec, a plan or notes. A doc can sit on its own, in a project or on an issue.",
		pickHint: "Docs are in the sidebar. Open one there, or start a new one here.",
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
		pickHint: "Designs are in the sidebar. Open one there, or start a new one here.",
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
		pickHint: "Whiteboards are in the sidebar. Open one there, or start a new one here.",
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
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: DocsPageMessage,
	queries: { docs: { query: Docs, args: ({ props }) => ({ filter: { kind: props.kind } }) } },
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		DocsPageMessage.match(message, {
			ClickedNew: () =>
				$.evolve({ error: null }).run(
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
					? $.evolve({ error: reason })
					: $.run(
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
		return Page(
			h,
			{ trail: [{ label: kind.heading }] },
			PageColumn(
				h,
				{ width: "reading" },
				model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				failedRead(h, kind.failed, h.queries.docs),
				docs !== undefined &&
					EmptyState(h, {
						title: none ? kind.none : kind.pick,
						hint: none ? kind.noneHint : kind.pickHint,
						art: kind.art,
						density: "comfortable",
						placement: "page",
						// with some already, too: on a phone the sidebar and its New button are put away
						actions: Button(h, { size: "sm" })
							.on("click", DocsPageMessage.ClickedNew())
							.children(kind.create),
					}),
			),
		)
	},
})
