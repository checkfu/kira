import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { FrameIcon } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import type { ContextMenuArea } from "../ui/uicontext/components/ContextMenu.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color } from "../ui/uicontext/components/tokens.stylex.ts"
import { treeDrag } from "./LayerTree.ts"
import { menuPageId, sideOf } from "./Pages.ts"
import { FocusName, panel } from "./SidePanel.ts"
import { side } from "./SideRows.ts"

// The design's pages, top to bottom in their order: pressed to be shown, carried to another place
// in the list, double-clicked to be named, and right-clicked for the rest.

const styles = stylex.create({
	shown: { display: "inline-flex", marginInlineStart: "auto", flexShrink: 0, color: color.muted },
})

export interface PageListTo<M> {
	readonly added: () => M
	readonly picked: (page: string) => M
	/** a page's name is to be typed over; null when that is given up */
	readonly renaming: (page: string | null) => M
	readonly renamed: (page: string, name: string) => M
	/** a page was carried onto another's row, and goes above it or below it */
	readonly moved: (page: string, over: string, side: "above" | "below") => M
	/** a key the rows don't answer */
	readonly idle: () => M
}

export const PageList = <M>(
	h: Html.H<M>,
	options: {
		readonly locked: boolean
		readonly pages: ReadonlyArray<{ readonly id: string; readonly name: string }>
		/** the page shown */
		readonly page: string | undefined
		/** the page whose name is being typed over */
		readonly renaming: string | null
		/** makes a row open the right-click menu */
		readonly menuArea: ContextMenuArea
		readonly to: PageListTo<M>
	},
) => {
	const { locked, pages, to } = options
	const list = h.ul.attrs(sx(side.list))
	return h.section.attrs({ "aria-label": "Pages" }).children(
		h.div
			.attrs(sx(panel.headed))
			.children(
				h.h2.attrs(sx(side.heading)).children("Pages"),
				!locked &&
					Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
						.attrs({ "aria-label": "Add a page" })
						.on("click", to.added())
						.children(FrameIcon(h, "plus")),
			),
		(locked
			? list
			: list.onMount(treeDrag(({ layer, over, where }) => to.moved(layer, over, sideOf(where))))
		).children(
			pages.map((each) =>
				h.li.key(each.id).children(
					options.renaming === each.id && !locked
						? Input(h, { style: panel.rename })
								.key(`rename:${each.id}`)
								// the name it starts with: a live value would put the old one back over the typing
								.attrs({ "aria-label": "Rename page", maxlength: "200", value: each.name })
								.onMount(FocusName())
								.on("change", ({ value }) => to.renamed(each.id, value))
								.on("blur", to.renaming(null))
								.on("keydown", ({ key }) => (key === "Escape" ? to.renaming(null) : to.idle()))
						: options.menuArea(h.div.attrs({ tabindex: "-1" }), menuPageId(each.id)).children(
								h.button
									.attrs({
										type: "button",
										"aria-current": each.id === options.page ? "page" : undefined,
										"data-row": each.id,
										...sx(panel.row, each.id === options.page && panel.current),
									})
									.on("click", to.picked(each.id))
									.on("dblclick", locked ? to.idle() : to.renaming(each.id))
									.on("keydown", ({ key }) =>
										key === "F2" && !locked ? to.renaming(each.id) : to.idle(),
									)
									.children(
										h.span.attrs(sx(side.name)).children(each.name),
										each.id === options.page &&
											h.span.attrs(sx(styles.shown)).children(FrameIcon(h, "check", 13)),
									),
							),
				),
			),
		),
	)
}
