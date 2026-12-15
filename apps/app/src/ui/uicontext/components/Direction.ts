import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { DirectionProvider } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Direction, DirectionKey, directionSource } from "./direction/key.ts"
import { localeSource } from "./locale/key.ts"

// Reading direction for the components that handle Left and Right themselves. Wrap a right-to-left app,
// or one region of a page, in the kit's `DirectionProvider` and set `dir` on the same element:
//
//   DirectionProvider(h, { props: { direction: "rtl" }, view: () => h.main.attr("dir", "rtl").children(...) })
//
// Each component reads the nearest provider through `reads: { direction }` and turns the arrow it got
// into the one meant in reading order, so Left moves forward in Arabic or Hebrew as Right does in English.
// Layout needs no provider: styles name sides by reading direction and follow `dir`.
//
// `ReadingDirectionProvider` shares the direction with pieces on any host too, through
// `directionSource` (direction/key.ts), and gives the kit's readers the same one.

/** The `reads` entry for the nearest `DirectionProvider`, if any. */
export const direction = { provider: DirectionProvider, optional: true } as const

type Provided = { readonly direction: "ltr" | "rtl" } | undefined

export const isRtl = (provided: Provided): boolean => provided?.direction === "rtl"

/**
 * The arrow in reading order: in right-to-left text Left and Right trade places, so a handler written
 * for "ArrowRight is next" holds in both directions. Other keys pass through.
 */
export const inlineKey = (key: string, provided: Provided): string =>
	!isRtl(provided)
		? key
		: key === "ArrowLeft"
			? "ArrowRight"
			: key === "ArrowRight"
				? "ArrowLeft"
				: key

const styles = stylex.create({
	mirror: { scale: { default: null, ":dir(rtl)": "-1 1" } },
})

/**
 * Mirrors an icon that points along the line (a chevron, an arrow, Back) in right-to-left text.
 * Leave icons that mean the same either way alone: play, check, search.
 */
export const mirrorInRtl = styles.mirror

const DirectionOwner = /* @__PURE__ */ Html.component({
	name: "ReadingDirection",
	props: Schema.Struct({ direction: Schema.optional(Direction) }),
	model: Schema.Struct({ document: Direction }),
	message: Schema.Never,
	reads: { locale: localeSource, outer: directionSource },
	shares: {
		key: DirectionKey,
		value: ({ props, model, reads }) =>
			props.direction ?? reads.outer ?? reads.locale?.direction ?? model.document,
		schema: Direction,
	},
}).make({
	// with nothing nearer saying, the page's own `dir`
	init: () => ({
		document:
			typeof document !== "undefined" && document.documentElement.dir === "rtl" ? "rtl" : "ltr",
	}),
	update: ($) => $.model,
	parts: (p, model) =>
		p.props.direction ?? p.reads.outer ?? p.reads.locale?.direction ?? model.document,
})

/**
 * Shares the reading direction with the pieces inside it, on any host's terms: `direction` when
 * given, else the nearest provider's or Locale's, else the document's `dir`. It draws nothing; set
 * `dir` on the element `view` returns.
 *
 *   ReadingDirectionProvider(h, { props: { direction: "rtl" }, view: (dir) => h.main.attr("dir", dir).children(...) })
 */
export const ReadingDirectionProvider = <M, R = never>(
	h: Html.H<M>,
	options: {
		readonly key?: string
		readonly props?: { readonly direction?: Direction }
		readonly view: (direction: Direction) => View.Content<M, R>
	},
): View.Content<M, R> =>
	DirectionOwner(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: options.props ?? {},
		view: (dir: Direction) =>
			DirectionProvider(h, { props: { direction: dir }, view: () => options.view(dir) }),
	}) as View.Content<M, R>
