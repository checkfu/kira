import { Command, UiSchema } from "effect/ui"
import type { Component, View } from "effect/ui"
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
		paddingBlock: space.sm,
		paddingInline: space.md,
		zIndex: 10,
		backgroundColor: color.overlay,
		borderRadius: corner.card,
		boxShadow: elevation.menu,
	},
	// the whole of the place it stands in, whatever lays that out
	place: { flexGrow: 1, gridColumn: "1 / -1", minWidth: 0 },
	actions: { display: "inline-flex", alignItems: "center", gap: space.sm, flexShrink: 0 },
})

export const DRAWN_WORDS = {
	page: "This page could not be shown",
	part: "This could not be shown",
	hint: "Something went wrong in it. What was saved before is kept.",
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

type Parts = Component.Headless.Parts<typeof Drawing>

const actionsOf = <M>(h: Html.H<M>, { again, reload }: Parts) =>
	h.span
		.attrs(sx(styles.actions))
		.children(
			again(Button(h, { size: "sm" })).children("Try again"),
			reload(Button(h, { size: "sm", emphasis: "outline" })).children("Reload"),
		)

const logged = <M>(h: Html.H<M>, error: unknown) =>
	FaultLogged(h, { key: String(error), props: { fault: error } })

/** What stands where nothing could be drawn. */
const inPlace = <M>(h: Html.H<M>, parts: Parts, error: unknown, title: string) =>
	h.div.attrs({ role: "alert", ...sx(styles.place) }).children(
		EmptyState(h, {
			title,
			hint: DRAWN_WORDS.hint,
			placement: "page",
			actions: actionsOf(h, parts),
		}),
		logged(h, error),
	)

/** What was drawn, or nothing where drawing it failed. */
const tried = <V>(draw: () => V): { readonly now: V } | undefined => {
	try {
		return { now: draw() }
	} catch {
		return undefined
	}
}

/** A page's `view`, kept from failing the page: `view: keptDrawn((h, model) => …)`. */
export const keptDrawn = <M, H, Model, V extends View.Content<M, unknown>>(
	view: (h: H & Html.H<M>, model: Model) => V,
) => {
	// what each open page drew last, for when the next try fails
	const last = new WeakMap<Opened, V>()
	return (h: H & Html.H<M>, model: Model): View.Child<M, View.Requirements<V>> => {
		// drawn here, while the page itself is: what `h.lazy` keeps is kept only for what a page draws
		// in its own drawing, and inside `Drawing`'s, which comes after, each would be drawn every time
		const drawn = tried(() => view(h, model))
		return Drawing(h, {
			view: (parts) => {
				try {
					// one that failed is tried here, where Try again asks for it, and what it throws is said
					const now = drawn === undefined ? view(h, model) : drawn.now
					last.set(parts.opened, now)
					return h.div.attrs(sx(styles.through)).children(now)
				} catch (error) {
					const before = last.get(parts.opened)
					return before === undefined
						? inPlace(h, parts, error, DRAWN_WORDS.page)
						: h.div
								.attrs(sx(styles.through))
								.children(
									before,
									h.div
										.attrs({ role: "alert", ...sx(styles.line) })
										.children(
											InlineNotice(h, { text: DRAWN_WORDS.line, action: actionsOf(h, parts) }),
										),
									logged(h, error),
								)
				}
			},
		})
	}
}

/**
 * What a page draws inside another component's own view, such as all that a context menu is over.
 * That component draws it, so a fault in it is past `keptDrawn` and would blank the place: it says so
 * there instead, and Try again draws it from the page's state.
 */
export const placeKept = <M, V extends View.Content<M, unknown>>(
	h: Html.H<M>,
	draw: () => V,
): View.Child<M, View.Requirements<V>> =>
	Drawing(h, {
		view: (parts) => {
			try {
				return h.div.attrs(sx(styles.through)).children(draw())
			} catch (error) {
				return inPlace(h, parts, error, DRAWN_WORDS.part)
			}
		},
	})
