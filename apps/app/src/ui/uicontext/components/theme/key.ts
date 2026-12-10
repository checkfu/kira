import { Component } from "effect/ui"
import { Schema } from "effect"
import { ThemeOptions } from "./custom.ts"

// Which design language and scheme a host without CSS draws in. The browser's pieces take theirs from
// StyleX themes and `color-scheme` on an ancestor and never read this; native pieces have no cascade,
// so the app's theme provider shares it and each piece reads it, as it reads the locale.

export const ThemeValue = /* @__PURE__ */ Schema.Struct({
	/** the design language: "default", or a theme such as "midnight" */
	name: Schema.String,
	scheme: Schema.Literals(["light", "dark"]),
	/** the person asked for less motion: travel and growth drop out, fades stay */
	reduceMotion: Schema.Boolean,
	/** the platform the app runs on, `Platform.OS`; iOS's looks where left out */
	os: Schema.optional(Schema.String),
	/** pixels per point on the device, for a hairline one pixel wide; 1 where left out */
	scale: Schema.optional(Schema.Number),
	/** the reader's text size, as a multiple of the default; 1 where left out */
	textScale: Schema.optional(Schema.Number),
	/** fonts the app has loaded, by family; the system's own where left out */
	fonts: Schema.Struct({
		sans: Schema.optional(Schema.String),
		mono: Schema.optional(Schema.String),
		serif: Schema.optional(Schema.String),
	}),
	/** the app's own theme over the language: its accent and feel (./custom.ts) */
	custom: Schema.optional(ThemeOptions),
})
export type ThemeValue = typeof ThemeValue.Type

/** The identity pieces read the theme by, without importing the provider. */
export const ThemeKey = Component.sharedKey({ name: "Theme", schema: ThemeValue })

/** The `reads` entry for the nearest theme provider, if any: `reads: { theme: themeSource }`. */
export const themeSource = { provider: ThemeKey, optional: true } as const
