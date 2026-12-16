import type { Html } from "effect/ui/html"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { panel } from "./SidePanel.ts"
import { side } from "./SideRows.ts"

// The design's components, listed under its pages: pressed, one puts a new instance of it on the
// page, or in the frame picked.

export interface ComponentListTo<M> {
	readonly inserted: (component: string) => M
}

export const ComponentList = <M>(
	h: Html.H<M>,
	options: {
		readonly locked: boolean
		readonly components: ReadonlyArray<{ readonly id: string; readonly name: string }>
		readonly to: ComponentListTo<NoInfer<M>>
	},
) =>
	options.components.length === 0
		? false
		: h.section.attrs({ "aria-label": "Components" }).children(
				h.div.attrs(sx(panel.headed)).children(h.h2.attrs(sx(side.heading)).children("Components")),
				h.ul.attrs(sx(side.list)).children(
					options.components.map((each) =>
						h.li.key(each.id).children(
							h.button
								.attrs({
									type: "button",
									"aria-label": `Insert ${each.name === "" ? "component" : each.name}`,
									title: "Put an instance of it on the page, or in the frame picked",
									disabled: options.locked ? "" : undefined,
									"data-row": each.id,
									...sx(panel.row),
								})
								.on("click", options.to.inserted(each.id))
								.children(
									h.span.attrs(sx(side.name)).children(each.name === "" ? "Component" : each.name),
								),
						),
					),
				),
			)
