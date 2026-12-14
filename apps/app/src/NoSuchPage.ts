import * as stylex from "@stylexjs/stylex"
import { Head } from "effect/ui"
import { Html } from "effect/ui/html"
import { Schema } from "effect"
import { AppRoute } from "./routes.ts"
import { ButtonLink } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { font, space } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	page: { display: "grid", gridTemplateRows: "auto minmax(0, 1fr)", height: "100%", minHeight: 0 },
	title: { margin: 0, padding: space.lg, fontSize: font.base },
})

/**
 * An address nothing answers: a link someone mistyped, or to something that is gone. It says so,
 * says why that happens, and gives one way back; the tab says it too, so a person with many tabs
 * can tell which one went nowhere.
 */
export const NoSuchPage = Html.component({
	name: "NoSuchPage",
	props: Schema.Struct({
		/** what the address was for, when it is known: "view". A page otherwise. */
		what: Schema.optional(Schema.String),
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Page not found")],
	view: (h) =>
		h.div.attrs(sx(styles.page)).children(
			h.h1.attrs(sx(styles.title)).children("Page not found"),
			EmptyState(h, {
				title: `There's no such ${h.props.what ?? "page"}`,
				hint: "Its address may be wrong, or what was here was removed for good.",
				actions: ButtonLink(h, AppRoute.print(AppRoute.Issues()), { size: "sm" }).children(
					"Go to Issues",
				),
				placement: "page",
			}),
		),
})
