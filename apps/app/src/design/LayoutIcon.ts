import type { Html } from "effect/ui/html"

// A frame's icon in the list of layers shows how it lays out what is in it.

type Styles = Readonly<Record<string, string>>

export type Layout = "row" | "column" | "grid" | "free"

/** How a frame lays its layers out, as its styles say; "free" leaves each where it was put. */
export const layoutOf = (styles: Styles): Layout => {
	const display = styles["display"] ?? ""
	return display === "grid" || display === "inline-grid"
		? "grid"
		: display === "flex" || display === "inline-flex"
			? (styles["flex-direction"] ?? "row").startsWith("column")
				? "column"
				: "row"
			: "free"
}

const PATHS: Readonly<Record<Layout, string>> = {
	row: "M4 4h16v16H4zM9 8v8M15 8v8",
	column: "M4 4h16v16H4zM8 9h8M8 15h8",
	grid: "M4 4h16v16H4zM12 4v16M4 12h16",
	free: "M8 3v18M16 3v18M3 8h18M3 16h18",
}

/** Drawn as the frame icons beside it are: `data-layout` names it, its row's words name the layer. */
export const LayoutIcon = <M>(h: Html.H<M>, layout: Layout) =>
	h.svg
		.attrs({
			width: "15",
			height: "15",
			viewBox: "0 0 24 24",
			fill: "none",
			stroke: "currentColor",
			"stroke-width": "1.65",
			"stroke-linecap": "round",
			"stroke-linejoin": "round",
			"aria-hidden": "true",
			"data-layout": layout,
		})
		.children(h.path.attrs({ d: PATHS[layout] }))
