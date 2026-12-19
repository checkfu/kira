import { Effect } from "effect"
import { formatNumber } from "../domain/Format.ts"
import { countLabels } from "./en/count.ts"
import type { LocaleValue } from "./key.ts"

// A piece's labels in the reader's language, on any host: the browser's pieces and the native ones
// read the same English tables (./en) and the same translations.

// Whether a provider has rendered in development, so a piece that ignores it can be told.
let provided = false

/** Called by a locale provider as it renders; `development` turns on the warning. */
export const markProvided = (development: boolean) => {
	provided = development
}

/**
 * What a piece's labels are read from: its component's `h`, `$` or parts helper, whose `reads` hold
 * the provider's locale when its component lists `localeSource`, and whose path names it in a warning.
 */
export type LabelSource = object & {
	readonly reads?: unknown
	readonly at?: unknown
	readonly "~self"?: unknown
}

type Vars<S extends string> = S extends `${string}{${infer V}}${infer Rest}`
	? (V extends "" ? never : V) | Vars<Rest>
	: never
type IsUnion<T, U = T> = T extends unknown ? ([U] extends [T] ? false : true) : never
type Value = string | number | null | undefined
type English = Readonly<Record<string, string>>
// a literal key names its placeholders; a key picked from a table (a union) can't, so its vars are optional
type VarsArg<D extends English, K extends keyof D> =
	true extends IsUnion<K>
		? [vars?: Readonly<Record<string, Value>>]
		: [Vars<D[K] & string>] extends [never]
			? []
			: [vars: { readonly [V in Vars<D[K] & string>]: Value }]

const warned = new Set<string>()

// The component behind an `h`, `$` or parts helper, for a warning: its path's last name, else its own.
const componentOf = (from: LabelSource): string => {
	const { at, "~self": self } = from as {
		readonly at?: unknown
		readonly "~self"?: { readonly definition?: { readonly name?: string } }
	}
	const path = typeof at === "string" ? at : (at as { readonly path?: unknown } | undefined)?.path
	const last = typeof path === "string" ? path.split("/").at(-1)?.split(/[[:(]/u)[0] : undefined
	return last || self?.definition?.name || "A component"
}

/** The locale a piece's `h` or `$` reads, if its component lists `localeSource` in `reads`. */
export const localeRead = (from: LabelSource): LocaleValue | undefined => {
	const reads = (from as { readonly reads?: { readonly locale?: LocaleValue } }).reads
	if (provided && (reads === undefined || !("locale" in reads))) {
		const name = componentOf(from)
		if (!warned.has(name)) {
			warned.add(name)
			Effect.runSync(
				Effect.logWarning(
					`${name} ignores the LocaleProvider above it, so its labels and formats stay English. Add \`reads: { locale: localeSource }\` to ${name}.`,
				),
			)
		}
	}
	return reads?.locale
}

/**
 * A piece's labels, from its own English table so it ships no other piece's words:
 * `const { t, tParts } = labels(tableLabels)`, from `locale/en/table.ts`. Combine tables with a spread.
 */
export const labels = <D extends English>(english: D) => ({
	/**
	 * A label in the reader's language: `t(h, "table.selectRow", { title })`. `h` (or `$`) is the
	 * component's; its `reads` must list `locale: localeSource`, or the label stays English.
	 */
	t: <K extends keyof D & string>(from: LabelSource, key: K, ...vars: VarsArg<D, K>): string => {
		const text = localeRead(from)?.labels[key] ?? english[key] ?? key
		const values: Readonly<Record<string, Value>> | undefined = vars[0]
		return values === undefined
			? text
			: text.replaceAll(/\{(\w+)\}/gu, (whole, name: string) =>
					name in values ? String(values[name]) : whole,
				)
	},
	/**
	 * A sentence with elements in it, in the translation's order: `tParts(h, "agentEditor.typeToConfirm",
	 * { name: h.strong.children(name) })` gives `["Type ", <strong>, " to confirm"]`. Pass the pieces to
	 * `children`, so a language can put the element where its grammar wants it.
	 */
	tParts: <V>(
		from: LabelSource,
		key: keyof D & string,
		parts: Readonly<Record<string, V | string | number>>,
	): ReadonlyArray<V | string> => {
		const text = localeRead(from)?.labels[key] ?? english[key] ?? key
		const out: Array<V | string> = []
		let last = 0
		for (const match of text.matchAll(/\{(\w+)\}/gu)) {
			if (match.index > last) {
				out.push(text.slice(last, match.index))
			}
			const part = parts[match[1]!]
			out.push(part === undefined ? match[0] : typeof part === "number" ? String(part) : part)
			last = match.index + match[0].length
		}
		if (last < text.length) {
			out.push(text.slice(last))
		}
		return out
	},
})

/** The nouns `countLabel(h, n, noun)` knows: each has `count.<noun>.one` and `count.<noun>.other`. */
export type CountNoun = keyof typeof countLabels extends infer K
	? K extends `count.${infer N}.other`
		? N
		: never
	: never

const pluralRules = new Map<string, Intl.PluralRules>()
const pluralOf = (locale: string | undefined, n: number): Intl.LDMLPluralRule => {
	let rules = pluralRules.get(locale ?? "")
	if (rules === undefined) {
		rules = new Intl.PluralRules(locale)
		pluralRules.set(locale ?? "", rules)
	}
	return rules.select(n)
}

/**
 * A count with its noun in the reader's language and plural form: `countLabel(h, 5, "item")` is "5 items",
 * or "5 Einträge" under German labels. A translation gives `count.<noun>.<form>` for each form its
 * language has ("one", "few", "many", "other"); a form it lacks falls back to its "other".
 */
export const countLabel = (from: LabelSource, n: number, noun: CountNoun, own?: string): string => {
	const shared = localeRead(from)
	const locale = own ?? shared?.locale
	const labels = shared?.labels ?? {}
	const text =
		labels[`count.${noun}.${pluralOf(locale, n)}`] ??
		labels[`count.${noun}.other`] ??
		countLabels[`count.${noun}.${n === 1 ? "one" : "other"}`]
	return text.replaceAll("{n}", formatNumber(n, locale))
}
