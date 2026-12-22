/**
 * What kind of value each of a design's tokens is: a color, a radius, a size of type. A token is
 * only a name and a value, so its kind is read from the name, which starts as Tailwind v4 starts
 * a theme's: `color-brand`, `radius-card`, `text-lg`. One named otherwise is a color when its
 * value is one, as tokens were before there were kinds.
 */

interface Named {
	readonly kind: string
	/** what its name starts with, before a hyphen */
	readonly prefix: string
	readonly label: string
	/** what a new one starts as, to be changed in place */
	readonly first: string
}

/** Every kind, in the order they are listed. */
export const TOKEN_KINDS = [
	{ kind: "color", prefix: "color", label: "Color", first: "#3b82f6" },
	{ kind: "radius", prefix: "radius", label: "Radius", first: "8px" },
	{ kind: "spacing", prefix: "spacing", label: "Spacing", first: "16px" },
	{ kind: "container", prefix: "container", label: "Container", first: "1024px" },
	{ kind: "breakpoint", prefix: "breakpoint", label: "Breakpoint", first: "768px" },
	{ kind: "family", prefix: "font", label: "Font family", first: "system-ui, sans-serif" },
	{ kind: "weight", prefix: "font-weight", label: "Font weight", first: "600" },
	{ kind: "size", prefix: "text", label: "Font size", first: "16px" },
	{ kind: "leading", prefix: "leading", label: "Line height", first: "1.5" },
	{ kind: "tracking", prefix: "tracking", label: "Letter spacing", first: "0.02em" },
	{ kind: "opacity", prefix: "opacity", label: "Opacity", first: "0.5" },
] as const satisfies ReadonlyArray<Named>
export type TokenKind = (typeof TOKEN_KINDS)[number]["kind"]

/** A token as its kind is read from it. */
export interface Tokened {
	readonly name: string
	readonly value: string
	readonly dark?: string | undefined
}

// Rebind aliases alongside their targets. CSS resolves each variable where it is defined.
export const tokensInMode = (
	tokens: ReadonlyArray<Tokened>,
	mode: string | undefined,
): ReadonlyArray<Tokened> =>
	mode === "dark"
		? tokens.map((token) => (token.dark === undefined ? token : { ...token, value: token.dark }))
		: tokens

// `font-weight-bold` starts as a font's does too: the longest start says it
const BY_LENGTH = TOKEN_KINDS.toSorted((one, other) => other.prefix.length - one.prefix.length)

const COLOR = /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl|hwb|lab|lch|oklab|oklch|color|color-mix)a?\(.*\))$/iu

/** How many tokens one may name through another, before its value is taken as it is. */
const DEEPEST = 8

/** CSS with each token it names written out as what that token is, however many steps away. */
export const resolved = (css: string, tokens: ReadonlyArray<Tokened>): string => {
	let now = css
	for (let step = 0; step < DEEPEST && now.includes("var("); step += 1) {
		now = now.replaceAll(
			/var\(\s*--([a-z][a-z0-9-]*)\s*\)/gu,
			(whole: string, name: string) => tokens.find((token) => token.name === name)?.value ?? whole,
		)
	}
	return now
}

/** What kind of value a token is; undefined when neither its name nor its value says. */
export const kindOf = (
	token: Tokened,
	tokens: ReadonlyArray<Tokened> = [],
): TokenKind | undefined =>
	BY_LENGTH.find(({ prefix }) => token.name.startsWith(`${prefix}-`))?.kind ??
	(COLOR.test(resolved(token.value, tokens).trim()) ? "color" : undefined)

const SPACED = /^(?:(?:row|column)-gap|(?:padding|margin)-.+|top|right|bottom|left)$/u
const SIZED = /^(?:min-|max-)?(?:width|height)$/u
const CORNER = /^border-.+-radius$/u
const BY_PROP: ReadonlyMap<string, ReadonlyArray<TokenKind>> = new Map([
	["font-family", ["family"]],
	["font-weight", ["weight"]],
	["font-size", ["size"]],
	["line-height", ["leading"]],
	["letter-spacing", ["tracking"]],
	["opacity", ["opacity"]],
])

/** The kinds of token a property takes; none for one no kind is of. A color's is its picker's. */
export const kindsFor = (prop: string): ReadonlyArray<TokenKind> =>
	SPACED.test(prop)
		? ["spacing"]
		: SIZED.test(prop)
			? ["container", "breakpoint", "spacing"]
			: CORNER.test(prop)
				? ["radius"]
				: (BY_PROP.get(prop) ?? [])

/** CSS that names a token, naming another in its place. */
export const renamedIn = (css: string, from: string, to: string): string =>
	css.replaceAll(/var\(\s*--([a-z][a-z0-9-]*)(?=\s*[,)])/gu, (whole: string, name: string) =>
		name === from ? `var(--${to}` : whole,
	)

/** The tokens CSS names with no fallback of its own: each draws nothing while it is not there. */
export const tokensNamed = (css: string): ReadonlyArray<string> =>
	[...css.matchAll(/var\(\s*--([a-z][a-z0-9-]*)\s*\)/gu)].flatMap(([, name]) =>
		name === undefined ? [] : [name],
	)

/** CSS that names a token, saying the token's value in its place. */
export const spelledOut = (css: string, token: string, value: string): string =>
	css.replaceAll(/var\(\s*--([a-z][a-z0-9-]*)\s*(?:,[^()]*)?\)/gu, (whole: string, name: string) =>
		name === token ? value : whole,
	)
