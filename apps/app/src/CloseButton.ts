import * as stylex from "@stylexjs/stylex"
import type { Html } from "effect/ui/html"
import { Button } from "./ui/uicontext/components/Button.ts"
import { color, icon } from "./ui/uicontext/components/tokens.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// The round X that closes a panel beside the page (a thread, the changes of a session), drawn as
// the kit's own panels draw theirs, and named for what it closes: a screen reader hears "Close
// thread", and nobody reads the word "Close" in the panel's head.

const styles = stylex.create({
	x: { width: 14, height: 14, display: "block", color: color.muted },
	stroke: {
		fill: "none",
		stroke: "currentColor",
		strokeWidth: icon.stroke,
		strokeLinecap: "round",
	},
})

/** The icon button that closes a panel, named `label` (the screen-reader name and its tooltip). */
export const CloseButton = <M>(
	h: Html.H<M>,
	options: { readonly label: string; readonly press: M },
) =>
	Button(h, { size: "sm", emphasis: "ghost", iconOnly: true })
		.attrs({ "aria-label": options.label, title: options.label })
		.on("click", options.press)
		.children(
			h.svg
				.attrs({ viewBox: "0 0 14 14", "aria-hidden": "true", ...sx(styles.x) })
				.children(h.path.attrs({ d: "M3.5 3.5l7 7M10.5 3.5l-7 7", ...sx(styles.stroke) })),
		)
