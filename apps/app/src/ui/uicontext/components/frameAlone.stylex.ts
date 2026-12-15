import * as stylex from "@stylexjs/stylex"

/**
 * Marks the app frame, so its rail, its sidebar and the page's header can step out of the way of
 * something inside it that wants the whole frame: an element with `data-frame-alone`. Nothing is
 * remembered: when that element goes, with its page or by itself, they are back.
 */
export const frameHost = stylex.defineMarker()
