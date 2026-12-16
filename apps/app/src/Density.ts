/**
 * How tall a list's row is, in pixels. The theme sets the row to this
 * (`density.listRow`) and each list tells its scroller the same number, so
 * the two can't disagree. A pointer gets a dense row; a finger, 44px to tap,
 * known once when the page loads (the way a device is held does not change its pointer).
 */
export const LIST_ROW =
	typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? 44 : 40
