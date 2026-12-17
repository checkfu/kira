import type { Html } from "effect/ui/html"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { Input } from "../ui/uicontext/components/FormControls.ts"
import { panel } from "./SidePanel.ts"
import { side } from "./SideRows.ts"

// The design's components, listed under its pages: pressed, one puts a new instance of it on the
// page, or in the frame picked; typed, the list is narrowed; with none yet, the panel says so and
// asks for one.

interface ComponentListTo<M> {
	readonly inserted: (component: string) => M
	/** the words typed to find a component by its name */
	readonly find: (text: string) => M
	/** every instance of the component on the shown page is picked */
	readonly instancesPicked: (component: string) => M
}

export const ComponentList = <M>(
	h: Html.H<M>,
	options: {
		readonly locked: boolean
		readonly components: ReadonlyArray<{ readonly id: string; readonly name: string }>
		/** the words typed to find a component by its name */
		readonly find: string
		/** every instance on the page, for the count beside each name */
		readonly instances: ReadonlyArray<{ readonly master: string }>
		readonly to: ComponentListTo<NoInfer<M>>
	},
) =>
	h.section.attrs({ "aria-label": "Components" }).children(
		h.div.attrs(sx(panel.headed)).children(h.h2.attrs(sx(side.heading)).children("Components")),
		// the list is narrowed as it is typed
		h.div.attrs(sx(panel.headed)).children(
			Input(h, { size: "sm", style: panel.find })
				.key("find-components")
				.attrs({
					"aria-label": "Find components",
					placeholder: "Find by name",
					value: options.find,
				})
				.on("change", ({ value }) => options.to.find(value)),
		),
		options.components.length === 0
			? h.div
					.attrs(sx(panel.none))
					.children(
						options.find === ""
							? "No components yet. Make one from a frame (⌥⌘K), or ask your agent."
							: "Nothing is named that.",
					)
			: h.ul.attrs(sx(side.list)).children(
					options.components.map((each) => {
						const name = each.name === "" ? "Component" : each.name
						const count = options.instances.filter((one) => one.master === each.id).length
						return h.li.key(each.id).children(
							h.button
								.attrs({
									type: "button",
									"aria-label": `Insert ${name}`,
									title: "Put an instance of it on the page, or in the frame picked",
									disabled: options.locked ? "" : undefined,
									"data-row": each.id,
									...sx(panel.row),
								})
								.on("click", options.to.inserted(each.id))
								.children(
									h.span.attrs(sx(side.name)).children(name),
									count > 0 &&
										h.span
											.attrs({ "aria-label": `${count} instances`, ...sx(panel.linked) })
											.children(String(count)),
								),
						)
					}),
				),
	)
