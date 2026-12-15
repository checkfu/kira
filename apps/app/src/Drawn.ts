import { Command, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { AppCommand } from "./AppCommand.ts"
import { ReloadPage } from "./PageStays.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, elevation, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A page that stays when a fault stops it from being drawn. A component whose view throws fails, and
// what it held goes with it. A view wrapped here never throws: the page keeps its state, what was last
// drawn stays with every part in it and the words in those parts, and a line above says the page is
// not up to date, with Try again. With nothing drawn yet, that is said in the page's place.

const styles = stylex.create({
	through: { display: "contents" },
	// over the page, which keeps its own layout under it
	line: {
		position: "fixed",
		insetBlockStart: space.sm,
		insetInline: 0,
		marginInline: "auto",
		width: "fit-content",
		maxWidth: "min(92vw, 720px)",
		zIndex: 10,
		backgroundColor: color.overlay,
		borderRadius: corner.card,
		boxShadow: elevation.menu,
	},
	actions: { display: "inline-flex", alignItems: "center", gap: space.sm, flexShrink: 0 },
})

export const DRAWN_WORDS = {
	page: {
		title: "This page could not be shown",
		hint: "Something went wrong in it. What was saved before is kept.",
	},
	line: "Something went wrong, and this page is not up to date. What you wrote is still here.",
} as const

/** Stands for one page that is open: what it drew last is kept by it. */
class Opened {
	readonly since = "opened"
}

const DrawnMessage = UiSchema.TaggedEnum({ PressedAgain: {}, PressedReload: {} })

const Drawing = Html.component({
	name: "Drawn",
	model: Schema.Struct({ tries: Schema.Int, opened: Schema.instanceOf(Opened) }),
	message: DrawnMessage,
	restore: false,
}).make({
	init: () => ({ tries: 0, opened: new Opened() }),
	update: ($, message) =>
		DrawnMessage.match(message, {
			// the state changed is what has the view called again
			PressedAgain: () => $.evolve({ tries: (tries) => tries + 1 }),
			PressedReload: () => $.evolve({}).run(ReloadPage.make({}).pipe(Command.asNoop)),
		}),
	parts: (p, { opened }) => ({
		opened,
		again: p.part("button", (button) => button.on("click", DrawnMessage.PressedAgain())),
		reload: p.part("button", (button) => button.on("click", DrawnMessage.PressedReload())),
	}),
})

const LogFault = AppCommand.make(
	"kira/LogDrawingFault",
	{ args: { fault: Schema.Unknown } },
	({ fault }) => Effect.logError("A page could not be drawn", fault),
)

/** Puts the fault in the log, once for as long as it stands. */
const FaultLogged = Html.component({
	name: "FaultLogged",
	model: Schema.Struct({}),
	message: Schema.Never,
	props: Schema.Struct({ fault: Schema.Unknown }),
}).make({
	init: ($) => $.set({}).run(LogFault.make({ fault: $.props.fault }).pipe(Command.asNoop)),
	update: ($) => $.model,
	view: (h) => h.span.attrs({ hidden: "" }),
})

/** A page's `view`, kept from failing the page: `view: keptDrawn((h, model) => …)`. */
export const keptDrawn = <M, H, Model, V extends View.Content<M, unknown>>(
	view: (h: H & Html.H<M>, model: Model) => V,
) => {
	// what each open page drew last, for when the next try fails
	const last = new WeakMap<Opened, V>()
	return (h: H & Html.H<M>, model: Model): View.Child<M, View.Requirements<V>> =>
		Drawing(h, {
			view: ({ opened, again, reload }) => {
				const actions = h.span
					.attrs(sx(styles.actions))
					.children(
						again(Button(h, { size: "sm" })).children("Try again"),
						reload(Button(h, { size: "sm", emphasis: "outline" })).children("Reload"),
					)
				try {
					const now = view(h, model)
					last.set(opened, now)
					return h.div.attrs(sx(styles.through)).children(now)
				} catch (error) {
					const logged = FaultLogged(h, { key: String(error), props: { fault: error } })
					const before = last.get(opened)
					return before === undefined
						? h.div
								.attrs({ role: "alert" })
								.children(
									EmptyState(h, { ...DRAWN_WORDS.page, placement: "page", actions }),
									logged,
								)
						: h.div
								.attrs(sx(styles.through))
								.children(
									before,
									h.div
										.attrs({ role: "alert", ...sx(styles.line) })
										.children(InlineNotice(h, { text: DRAWN_WORDS.line, action: actions })),
									logged,
								)
				}
			},
		})
}
