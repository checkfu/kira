import { Component } from "effect/ui"
import { Schema } from "effect"

/** What a `LocaleProvider` shares with the pieces inside it. */
export const LocaleValue = /* @__PURE__ */ Schema.Struct({
	/** the BCP 47 language tag text and formats follow: "de-DE" */
	locale: Schema.String,
	direction: Schema.Literals(["ltr", "rtl"]),
	/** the currency amounts are shown in when a piece isn't told: "EUR" */
	currency: Schema.optional(Schema.String),
	/** the time zone dates are shown in when a piece isn't told: "Europe/Berlin" */
	timeZone: Schema.optional(Schema.String),
	/** labels by key, in place of the English ones; a key left out stays English */
	labels: Schema.Record(Schema.String, Schema.String),
})
export type LocaleValue = typeof LocaleValue.Type

/** The identity pieces read the locale by, without importing the provider. */
export const LocaleKey = Component.sharedKey({ name: "Locale", schema: LocaleValue })

/** The `reads` entry for the nearest `LocaleProvider`, if any: `reads: { locale: localeSource }`. */
export const localeSource = { provider: LocaleKey, optional: true } as const
