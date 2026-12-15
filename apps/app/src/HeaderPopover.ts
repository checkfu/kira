import * as stylex from "@stylexjs/stylex"

// A channel header's popovers (pins, files, search) open under buttons near the middle of a phone's
// header: anchored to their button they ran off the screen's edge. On a narrow screen they take the
// screen's width instead, centred below the header.
//
// These replace the Popover's own rules whole, so where there is room they say what its `bottom-end`
// does: a default of null here left it at the screen's edge, away from its button.
const NARROW = "@media (max-width: 639px)"

export const headerPopover = stylex.create({
	fit: {
		insetInlineStart: { default: "auto", [NARROW]: 0 },
		insetInlineEnd: { default: "anchor(self-end)", [NARROW]: 0 },
		marginInline: { default: 0, [NARROW]: "auto" },
		positionTryFallbacks: { default: "flip-block, flip-inline", [NARROW]: "none" },
	},
})
