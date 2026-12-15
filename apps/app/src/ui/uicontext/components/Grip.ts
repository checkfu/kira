import type { Html } from "effect/ui/html"
import { sx } from "./Sx.ts"
import type { Style } from "./Sx.ts"

// The mark of a handle something is dragged by: two columns of three dots, as tall and as dark as a
// 14px plus beside it. Drawn at the size `style` gives it.

export const Grip = <M>(h: Html.H<M>, style: Style) =>
	h.svg
		.attrs({ viewBox: "0 0 14 14", "aria-hidden": "true", fill: "currentColor", ...sx(style) })
		.children(
			...[3.3, 7, 10.7].flatMap((y) =>
				[5, 9].map((x) => h.circle.attrs({ cx: String(x), cy: String(y), r: "1.3" })),
			),
		)
