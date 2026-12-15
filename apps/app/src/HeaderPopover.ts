import * as stylex from "@stylexjs/stylex"

// A channel header's popovers (pins, files, search) open under buttons near the middle of a phone's
// header: anchored to their button they ran off the screen's edge. On a narrow screen they take the
// screen's width instead, centred below the header.
const NARROW = "@media (max-width: 639px)"

export const headerPopover = stylex.create({
	fit: {
		insetInlineStart: { default: null, [NARROW]: 0 },
		insetInlineEnd: { default: null, [NARROW]: 0 },
		marginInline: { default: null, [NARROW]: "auto" },
		positionTryFallbacks: { default: null, [NARROW]: "none" },
	},
})
