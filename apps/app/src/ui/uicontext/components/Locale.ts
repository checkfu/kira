import { Html } from "effect/ui/html"
import { directionOf } from "./direction/key.ts"
import { ReadingDirectionProvider } from "./Direction.ts"
import type { View } from "effect/ui"
import { Schema } from "effect"
import { localeLabels } from "./locale/en/locale.ts"
import { LocaleKey, localeSource, LocaleValue } from "./locale/key.ts"
import { labels, localeRead, markProvided } from "./locale/labels.ts"
import type { Reader } from "./locale/labels.ts"
export { countLabel, type CountNoun } from "./locale/labels.ts"

// One locale for the app: its language and formats, its reading direction, and the words pieces say
// to screen readers. Wrap the app, or one region, in `LocaleProvider`; each piece reads the nearest one.
// A piece's own `locale` prop still wins for its formats.
//
//   LocaleProvider(h, { props: { locale: "de-DE", labels: de }, view: (l) => h.main.attrs({ lang: l.locale, dir: l.direction }).children(...) })

export { LocaleKey, labels, localeRead, localeSource, LocaleValue }

export { directionOf }

export const LocaleProviderProps = /* @__PURE__ */ Schema.Struct({
	/** the BCP 47 tag: "de-DE", "ar-EG" */
	locale: Schema.String,
	/** the reading direction; the language's own by default */
	direction: Schema.optional(Schema.Literals(["ltr", "rtl"])),
	currency: Schema.optional(Schema.String),
	timeZone: Schema.optional(Schema.String),
	/** a translation such as `de`; English where it has no key */
	labels: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})
export type LocaleProviderProps = typeof LocaleProviderProps.Type

const valueOf = (props: LocaleProviderProps): LocaleValue => ({
	locale: props.locale,
	direction: props.direction ?? directionOf(props.locale),
	...(props.currency === undefined ? {} : { currency: props.currency }),
	...(props.timeZone === undefined ? {} : { timeZone: props.timeZone }),
	labels: props.labels ?? {},
})

const LocaleOwner = /* @__PURE__ */ Html.component({
	name: "Locale",
	props: LocaleProviderProps,
	model: Schema.Struct({}),
	message: Schema.Never,
	shares: { key: LocaleKey, value: ({ props }) => valueOf(props), schema: LocaleValue },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	parts: (p) => {
		// a phone has no location, and under Metro no import.meta to read
		markProvided(typeof location !== "undefined" && import.meta.env?.DEV === true)
		return valueOf(p.props)
	},
})

/**
 * Gives the pieces inside it a language, formats, a reading direction and labels. It draws nothing:
 * set `lang` and `dir` on the element `view` returns. It also shares the direction, with the
 * kit's readers and with pieces on any host, so arrow keys follow it.
 */
export const LocaleProvider = <M, R = never>(
	h: Html.H<M>,
	options: {
		readonly key?: string
		/** the locale, and optionally the direction, currency, time zone and labels: `{ locale: "de-DE", labels: de }` */
		readonly props: LocaleProviderProps
		/** what it wraps, given the resolved locale; set `lang` and `dir` from it on the element it returns */
		readonly view: (locale: LocaleValue) => View.Content<M, R>
	},
): View.Content<M, R> =>
	// what the pieces inside read is optional, so the provider asks nothing of the page around it
	LocaleOwner(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: options.props,
		view: (locale) =>
			ReadingDirectionProvider(h, {
				props: { direction: locale.direction },
				view: () => options.view(locale),
			}),
	}) as View.Content<M, R>

const { t } = labels(localeLabels)

/**
 * A name with the notes that apply to it, for an accessible label: `withNotes(h, "Ada", [muted && t(h,
 * "call.muted")])` is "Ada, muted". Each note is a whole word or phrase; the translation says how one joins.
 */
export const withNotes = (
	from: Reader,
	label: string,
	notes: ReadonlyArray<string | false | undefined>,
): string =>
	notes.reduce<string>(
		(text, note) =>
			note === false || note === undefined || note === ""
				? text
				: t(from, "locale.withNote", { label: text, note }),
		label,
	)

/** A piece's own value, else the provider's: a string when the piece always has one. */
interface Fallback {
	(from: Reader, own: string): string
	(from: Reader, own: string | undefined): string | undefined
}

/** The language formats follow: the piece's own `locale` prop, else the provider's, else the reader's browser's. */
export const localeOf = ((from: Reader, own: string | undefined) =>
	own ?? localeRead(from)?.locale) as Fallback

/** The time zone dates show in: the piece's own, else the provider's, else the reader's. */
export const timeZoneOf = ((from: Reader, own: string | undefined) =>
	own ?? localeRead(from)?.timeZone) as Fallback

/** The currency amounts show in: the piece's own, else the provider's. */
export const currencyOf = ((from: Reader, own: string | undefined) =>
	own ?? localeRead(from)?.currency) as Fallback

const filled = new WeakMap<object, { readonly key: string; readonly props: object }>()

/**
 * A piece's props with `locale`, `timeZone` and `currency` taken from the provider where the piece
 * sets none, for helpers that read props without `h`. The same props give the same object back.
 */
export const withLocale = <
	P extends {
		readonly locale?: string | undefined
		readonly timeZone?: string | undefined
		readonly currency?: string | undefined
	},
>(
	from: Reader,
	props: P,
): P => {
	const shared = localeRead(from)
	if (shared === undefined) {
		return props
	}
	const fill = {
		...(props.locale === undefined ? { locale: shared.locale } : {}),
		...(props.timeZone === undefined && shared.timeZone !== undefined
			? { timeZone: shared.timeZone }
			: {}),
		...(props.currency === undefined && shared.currency !== undefined
			? { currency: shared.currency }
			: {}),
	}
	const key = JSON.stringify(fill)
	if (key === "{}") {
		return props
	}
	const cached = filled.get(props)
	if (cached?.key === key) {
		return cached.props as P
	}
	const out = { ...props, ...fill }
	filled.set(props, { key, props: out })
	return out
}

/** `{ [key]: value }`, or nothing when there's no value: `...given("locale", localeOf(h, props.locale))`. */
export const given = <K extends string, V>(
	key: K,
	value: V | undefined,
): { readonly [P in K]?: V } =>
	(value === undefined ? {} : { [key]: value }) as { readonly [P in K]?: V }
