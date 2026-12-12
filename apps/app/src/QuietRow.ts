import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { FrameIcon } from "./ui/uicontext/components/AppFrame.ts"
import type { FrameIconName } from "./ui/uicontext/components/AppFrame.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { Button } from "./ui/uicontext/components/Button.ts"

// Under a record's description: what can be put on it. A part that holds nothing is one small
// control in a row of them; a part that holds something, or is being filled in, takes a line of
// its own above the row, under its heading.

export const quiet = stylex.create({
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2, rowGap: 20 },
	/** a part that decides by what it holds: a list or an open form is a line of its own */
	part: {
		order: { default: 1, ":has(ul, form)": 0 },
		flexBasis: { default: "auto", ":has(ul, form)": "100%" },
		minWidth: 0,
	},
	/** a part that holds something */
	full: { order: 0, flexBasis: "100%", minWidth: 0 },
	/** a part with nothing in it: its one control */
	small: { order: 1, minWidth: 0 },
	control: { color: color.muted },
	/** a description in the row: as tall as its words, not a block held open */
	text: { minHeight: 48 },
})

/** One small control of the row: an icon, named for readers and on hover. */
export const QuietAction = <M>(
	h: Html.H<M>,
	options: { readonly label: string; readonly icon: FrameIconName },
) =>
	Button(h, { size: "sm", emphasis: "ghost", style: quiet.control })
		.attrs({ "aria-label": options.label, title: options.label })
		.children(FrameIcon(h, options.icon))
