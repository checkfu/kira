// Numbers, counts, names and file names as people read them. Every component formats through these,
// so "1,284 members", "1 member" and "CM" come out the same everywhere.

import { Schema } from "effect"

const numberFormats = new Map<string, Intl.NumberFormat>()
const pluralRules = new Map<string, Intl.PluralRules>()
const listFormats = new Map<string, Intl.ListFormat>()
const dateFormats = new Map<string, Intl.DateTimeFormat>()
const english = new Intl.PluralRules("en")

const cached = <F>(cache: Map<string, F>, key: string, make: () => F): F => {
	let format = cache.get(key)
	if (format === undefined) {
		format = make()
		cache.set(key, format)
	}
	return format
}

/**
 * A number in the reader's `locale`: `1284` reads "1,284". `options` are the platform's number
 * options: `{ notation: "compact" }` reads "1.3K". Anything that isn't a finite number reads "—".
 */
export const formatNumber = (
	n: number,
	locale?: string,
	options?: Intl.NumberFormatOptions,
): string => {
	if (!Number.isFinite(n)) {
		return "—"
	}
	const key = `${locale ?? ""}|${options === undefined ? "" : JSON.stringify(options)}`
	const format = cached(numberFormats, key, () => new Intl.NumberFormat(locale, options))
	return options?.notation === "compact" && !compactWorks(key, format)
		? compact(n, locale, options)
		: format.format(n)
}

// whether the engine writes this compact format: Android's takes compact notation, and with a
// currency writes the number in full ("$1,500.0"), so each format is tried once on 1500
const compactProbes = new Map<string, boolean>()
const compactWorks = (key: string, format: Intl.NumberFormat) =>
	cached(compactProbes, key, () => !/\d[,.\s\u00a0\u202f]\d{3}|\d{4}/u.test(format.format(1500)))

// Android's JavaScript engine ignores compact notation and writes "$835,000.0": scale the number
// and add the short scale's letter instead, as the browser's English does
const scales = [
	[1e12, "T"],
	[1e9, "B"],
	[1e6, "M"],
	[1e3, "K"],
] as const
const compact = (
	n: number,
	locale: string | undefined,
	{ notation: _, ...options }: Intl.NumberFormatOptions,
): string => {
	const [size, letter] = scales.find(([size]) => Math.abs(n) >= size) ?? [1, ""]
	return `${formatNumber(n / size, locale, { minimumFractionDigits: 0, maximumFractionDigits: size === 1 ? 0 : 1, ...options })}${letter}`
}

/** An amount of money: `formatMoney(1250)` reads "$1,250.00"; pass `{ maximumFractionDigits: 0 }` for whole amounts. */
export const formatMoney = (
	n: number,
	currency = "USD",
	options: Intl.NumberFormatOptions = {},
	locale?: string,
): string => formatNumber(n, locale, { style: "currency", currency, ...options })

/** A fraction as a percentage: `formatPercent(0.125, 1)` reads "12.5%". */
export const formatPercent = (
	fraction: number,
	digits = 0,
	options: Intl.NumberFormatOptions = {},
	locale?: string,
): string =>
	formatNumber(fraction, locale, { style: "percent", maximumFractionDigits: digits, ...options })

/** Which plural form `n` takes in `locale`: "one", "other", and in some languages "few" or "many". */
export const pluralOf = (n: number, locale?: string): Intl.LDMLPluralRule =>
	cached(pluralRules, locale ?? "", () => new Intl.PluralRules(locale)).select(n)

/**
 * The platform's date and time format for `locale` and `options`, made once and kept: making one
 * costs far more than using it, and a list of rows formats a time in each.
 */
export const dateTimeFormat = (
	locale: string | undefined,
	options: Intl.DateTimeFormatOptions,
): Intl.DateTimeFormat =>
	cached(
		dateFormats,
		`${locale ?? ""}|${JSON.stringify(options)}`,
		() => new Intl.DateTimeFormat(locale, options),
	)

/** Names joined as a sentence says them: "Ada, Grace and Lin", or "Ada or Grace" with `"disjunction"`. */
export const formatList = (
	items: ReadonlyArray<string>,
	locale?: string,
	type: "conjunction" | "disjunction" = "conjunction",
): string =>
	cached(
		listFormats,
		`${locale ?? ""}|${type}`,
		() => new Intl.ListFormat(locale, { type }),
	).format(items)

/**
 * A count and the noun that agrees with it: `formatCount(1284, "member")` reads "1,284 members",
 * `formatCount(1, "reply", "replies")` reads "1 reply". The number follows `locale`; the nouns are
 * the caller's words, so they agree by English rules.
 */
export const formatCount = (n: number, one: string, other = `${one}s`, locale?: string): string =>
	`${formatNumber(n, locale)} ${english.select(n) === "one" ? one : other}`

// Suffixes that aren't a surname: "Christopher Montgomery III" is CM, not CI.
const SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv", "v", "phd", "md", "esq"])
const graphemes =
	typeof Intl.Segmenter === "function"
		? new Intl.Segmenter(undefined, { granularity: "grapheme" })
		: undefined

/** The first user-perceived character: a whole emoji or accented letter, never half of one. */
const firstGrapheme = (word: string) => {
	if (graphemes === undefined) {
		return Array.from(word)[0] ?? ""
	}
	for (const { segment } of graphemes.segment(word)) {
		return segment
	}
	return ""
}

const initialsNow = (name: string): string => {
	const words = name
		.trim()
		.split(/\s+/u)
		.filter((w) => w !== "" && !SUFFIXES.has(w.toLowerCase().replaceAll(/[.,]/gu, "")))
	const lettered = words.filter((w) => /^\p{L}/u.test(firstGrapheme(w)))
	const picked =
		lettered.length === 0
			? words.slice(0, 1)
			: lettered.length === 1
				? lettered
				: [lettered[0]!, lettered.at(-1)!]
	return picked.map((w) => firstGrapheme(w).toLocaleUpperCase()).join("")
}

// a canvas or a list draws the same people's initials on every frame
const initialsOf = new Map<string, string>()

/**
 * Up to two initials: the first and last names, skipping suffixes (Jr, III) and words that start
 * with no letter (an emoji). "Aleksandra Wiśniewska-Kowalczyk" is AW, "dana" is D, "王秀英" is 王.
 */
export const initials = (name: string): string => {
	const known = initialsOf.get(name)
	if (known !== undefined) {
		return known
	}
	if (initialsOf.size > 1000) {
		initialsOf.clear()
	}
	const made = initialsNow(name)
	initialsOf.set(name, made)
	return made
}

/**
 * Shortens `text` to `max` characters by cutting from the middle, keeping a file's extension:
 * "Q3 Board Deck — FINAL (revised) v12.pdf" keeps "v12.pdf" in view. Short text is unchanged.
 */
export const middleTruncate = (text: string, max: number): string => {
	const chars = Array.from(text)
	if (chars.length <= max) {
		return text
	}
	const dot = text.lastIndexOf(".")
	const extension = dot > 0 && text.length - dot <= 8 ? Array.from(text.slice(dot)).length : 0
	const tail = Math.max(extension + 4, Math.floor((max - 1) / 3))
	const head = Math.max(1, max - 1 - tail)
	return `${chars.slice(0, head).join("").trimEnd()}…${chars
		.slice(chars.length - tail)
		.join("")
		.trimStart()}`
}

/**
 * Parts of a spoken label as sentences: "Which cafés?. Needs input" reads "Which cafés? Needs input",
 * since a part that already ends a sentence takes no period. Empty and missing parts drop out.
 */
export const sentences = (parts: ReadonlyArray<string | undefined | null | false>): string =>
	parts
		.filter((p): p is string => typeof p === "string" && p.trim() !== "")
		.reduce(
			(said, part) =>
				said === "" ? part : `${said}${/[.!?…:]["'”’)]?$/u.test(said) ? "" : "."} ${part}`,
			"",
		)

/** An amount with its unit: 3 tasks, 12 credits, or money with an ISO 4217 currency. */
export const Amount = /* @__PURE__ */ Schema.Union([
	Schema.Struct({ value: Schema.Number, unit: Schema.String }),
	Schema.Struct({ value: Schema.Number, currency: Schema.String }),
])
export type Amount = typeof Amount.Type

/** "3 tasks", "1,200 credits", "$0.42". */
export const formatAmount = (amount: Amount, locale?: string) =>
	"currency" in amount
		? formatMoney(amount.value, amount.currency, { maximumFractionDigits: 4 }, locale)
		: `${formatNumber(amount.value, locale)} ${amount.unit}`

/** "18.6K": a token count as people read it. */
export const formatTokenCount = (n: number) => {
	if (!Number.isFinite(n) || n < 0) {
		return "—"
	}
	if (n < 1000) {
		return String(Math.round(n))
	}
	const [value, unit] = n >= 1_000_000 ? [n / 1_000_000, "M"] : [n / 1000, "K"]
	return `${value >= 100 ? Math.round(value) : Math.round(value * 10) / 10}${unit}`
}

/** "$0.42", "$12", "<$0.01": a cost in dollars. */
export const formatCost = (dollars: number, locale?: string) => {
	if (!Number.isFinite(dollars) || dollars < 0) {
		return "—"
	}
	if (dollars > 0 && dollars < 0.01) {
		return "<$0.01"
	}
	return formatNumber(dollars, locale ?? "en-US", {
		style: "currency",
		currency: "USD",
		maximumFractionDigits: dollars < 100 ? 2 : 0,
		minimumFractionDigits: dollars < 100 ? 2 : 0,
	})
}
