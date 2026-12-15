import * as stylex from "@stylexjs/stylex"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { touchArea } from "./ui/uicontext/components/touch.stylex.ts"

// A channel header's popovers (pins, files, search) open under buttons near the middle of a phone's
// header: anchored to their button they ran off the screen's edge. On a narrow screen they take the
// screen's width instead, centred below the header.
//
// These replace the Popover's own rules whole, so where there is room they say what its `bottom-end`
// does: a default of null here left it at the screen's edge, away from its button.
const NARROW = "@media (max-width: 639px)"

export const headerPopover = stylex.create({
	// the button one opens under, the size of a header's round buttons as other pages draw theirs,
	// with no ring at rest. Drawn 28px, a finger gets 44px up and down, and across as far as half the
	// toolbar's 6px gap: no two take each other's taps, and they leave the channel's name its room
	button: {
		width: 28,
		height: 28,
		minWidth: 28,
		padding: 0,
		borderRadius: 999,
		color: { default: color.muted, ":hover": color.fg },
		position: "relative",
		"::after": {
			content: touchArea.content,
			position: "absolute",
			// from inside the button's own 1px border
			insetInline: -4,
			insetBlock: touchArea.reach,
		},
	},
	fit: {
		insetInlineStart: { default: "auto", [NARROW]: 0 },
		insetInlineEnd: { default: "anchor(self-end)", [NARROW]: 0 },
		marginInline: { default: 0, [NARROW]: "auto" },
		positionTryFallbacks: { default: "flip-block, flip-inline", [NARROW]: "none" },
	},
})
