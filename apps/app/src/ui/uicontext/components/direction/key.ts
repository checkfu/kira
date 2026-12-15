import { Component } from "effect/ui"
import { Schema } from "effect"

// Reading direction with no host: the key pieces read it by, and the rules that follow it. Each
// host's `ReadingDirectionProvider` shares it: the browser's from its prop, the Locale provider or
// the document; the phone's from its prop, the Locale provider or the device's layout.

export const Direction = /* @__PURE__ */ Schema.Literals(["ltr", "rtl"])
export type Direction = typeof Direction.Type

const rtlLanguages = new Set(["ar", "dv", "fa", "he", "ku", "ps", "sd", "ug", "ur", "yi"])

/** The reading direction a language is written in: "ar-EG" reads right to left. */
export const directionOf = (locale: string): Direction =>
	rtlLanguages.has(locale.split(/[-_]/u)[0]!.toLowerCase()) ? "rtl" : "ltr"

/** The identity pieces read the direction by, without importing a provider. */
export const DirectionKey = /* @__PURE__ */ Component.sharedKey({
	name: "ReadingDirection",
	schema: Direction,
})

/** The `reads` entry for the nearest `ReadingDirectionProvider`, if any: `reads: { direction: directionSource }`. */
export const directionSource = { provider: DirectionKey, optional: true } as const

/** The direction a piece follows: its provider's, else its locale's, else left to right. */
export const readingDirection = (reads: {
	readonly direction?: Direction | undefined
	readonly locale?: { readonly direction: Direction } | undefined
}): Direction => reads.direction ?? reads.locale?.direction ?? "ltr"

/**
 * The arrow in reading order: in right-to-left text Left and Right trade places, so a handler written
 * for "ArrowRight is next" holds in both directions. Other keys pass through.
 */
export const inlineKey = (key: string, direction: Direction): string =>
	direction === "ltr"
		? key
		: key === "ArrowLeft"
			? "ArrowRight"
			: key === "ArrowRight"
				? "ArrowLeft"
				: key
