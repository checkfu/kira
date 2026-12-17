import * as stylex from "@stylexjs/stylex"
import { Queue, Schema, Stream, Effect } from "effect"
import { Mount } from "effect/ui"
import type { Html } from "effect/ui/html"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { isElement } from "../ui/uicontext/components/Nodes.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, density, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { DesignPageMessage } from "./DesignPageMessages.ts"

// The one sidebar, from inside a design. Its column is the shell's; what fills it depends on where
// the person is: Inside, the design's own pages and layers, or the List of designs, the section's
// switcher, with the open design marked. The route says Inside by being a design's, and the page
// starts over at Inside whenever the route changes, since each design's address is its own page.

export const SideLevel = Schema.Union([
	Schema.TaggedStruct("Inside", {}),
	Schema.TaggedStruct("List", {}),
])
export type SideLevel = typeof SideLevel.Type

export const INSIDE: SideLevel = { _tag: "Inside" }
export const LISTED: SideLevel = { _tag: "List" }

const styles = stylex.create({
	back: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		width: "100%",
		height: density.header,
		paddingInline: 8,
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		fontFamily: "inherit",
		fontSize: font.base,
		fontWeight: 500,
		textAlign: "start",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	words: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	name: {
		margin: 0,
		paddingInline: 8,
		paddingBlockEnd: 8,
		fontSize: font.base,
		fontWeight: 500,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
})

/**
 * The top of the column: Inside, a back arrow with the section's name and under it the design's;
 * in the List, an arrow back to the design with its name. Each case is the row that goes the
 * other way, and the one case is drawn on its own line, level with the rail's first icon.
 */
export const sideHeader = <M>(
	h: Html.H<M>,
	options: {
		readonly level: SideLevel
		/** the section's name: "Designs" */
		readonly section: string
		/** the open design's name */
		readonly name: string
		readonly to: { readonly list: () => M; readonly inside: () => M }
	},
) => {
	switch (options.level._tag) {
		case "Inside":
			return [
				h.button
					.key("to-list")
					.attrs({
						type: "button",
						"aria-label": `Show all ${options.section.toLowerCase()}`,
						title: `Show all ${options.section.toLowerCase()}`,
						...sx(styles.back),
					})
					.on("click", options.to.list())
					.children(
						FrameIcon(h, "back", 16),
						h.span.attrs(sx(styles.words)).children(options.section),
					),
				h.h2.key("name").attrs(sx(styles.name)).children(options.name),
			]
		case "List":
			return [
				h.button
					.key("to-inside")
					.attrs({
						type: "button",
						"aria-label": `Back to ${options.name}`,
						title: `Back to ${options.name}`,
						...sx(styles.back),
					})
					.on("click", options.to.inside())
					.children(
						FrameIcon(h, "back", 16),
						h.span.attrs(sx(styles.words)).children(options.name),
					),
			]
	}
}

/**
 * A press on the open design's own row in the list: it goes where the design already is, so the
 * address does not change and nothing else would tell the column to show its layers again.
 */
export const HearOpenRow = /* @__PURE__ */ Mount.makeStream(
	"DesignPage.HearOpenRow",
	{},
	(node: HTMLElement) =>
		Stream.callback<typeof DesignPageMessage.Type>((queue) => {
			const click = (event: MouseEvent) => {
				if (isElement(event.target) && event.target.closest('a[aria-current="page"]') !== null) {
					Queue.offerUnsafe(queue, DesignPageMessage.ClickedBackInside())
				}
			}
			return Effect.acquireRelease(
				Effect.sync(() => {
					node.addEventListener("click", click)
					return () => node.removeEventListener("click", click)
				}),
				(cleanup) => Effect.sync(cleanup),
			)
		}),
)
