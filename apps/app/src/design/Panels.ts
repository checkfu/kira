import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"

// What stands around the canvas, and the ways to have more of the canvas: the lists, the tools and
// the inspector put away, or everything but the file's name and the tools. Comments are beside the
// canvas only when asked for, so asking for them shows them whatever else is away.

export const Panels = Schema.Literals([
	"shown",
	/** the lists, the tools and the inspector are away; the page's header stays */
	"hidden",
	/** the header, the lists and the inspector are away: the name stands over the canvas, the tools beside it */
	"minimal",
])
export type Panels = typeof Panels.Type

/** A way to see less, asked for: that one, or with it on already everything again. */
export const panelsAsked = (now: Panels, asked: "hidden" | "minimal"): Panels =>
	now === asked ? "shown" : asked

const styles = stylex.create({
	bar: {
		position: "absolute",
		insetBlockStart: 12,
		display: "flex",
		alignItems: "center",
		maxWidth: "calc(50% - 16px)",
		padding: 2,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		backgroundColor: color.panel,
		zIndex: 1,
	},
	// up against the edge: lower, it lay over the name of a frame where a design opens
	name: { insetInlineStart: 12, insetBlockStart: 4 },
	back: { insetInlineEnd: 12 },
})

/** What stands over the canvas while panels are away: the file's name when its header is too, and the way back. */
export const PanelsAway = <M, R = never>(
	h: Html.H<M>,
	options: {
		readonly panels: Panels
		readonly name: View.Input<M, R>
		readonly shown: M
	},
): ReadonlyArray<View.Content<M, R>> =>
	options.panels === "shown"
		? []
		: [
				...(options.panels === "minimal"
					? [h.div.key("floating-name").attrs(sx(styles.bar, styles.name)).children(options.name)]
					: []),
				h.div
					.key("panels-back")
					.attrs(sx(styles.bar, styles.back))
					.children(
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", options.shown)
							.children("Show panels"),
					),
			]
