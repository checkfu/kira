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
	{ kind: "easing", prefix: "ease", label: "Easing", first: "cubic-bezier(0.2, 0, 0, 1)" },
] as const satisfies ReadonlyArray<Named>
export type TokenKind = (typeof TOKEN_KINDS)[number]["kind"]

/** A token as its kind is read from it. */
export interface Tokened {
	readonly name: string
	readonly value: string
	readonly dark?: string | undefined
	/** its values in the design's other modes, by the mode's name */
	readonly modes?: Readonly<Record<string, string>> | undefined
}

// A mode is a name some tokens have a value of their own for: `dark`, which every design has, and
// any a design gives one, such as `compact` or `brand-b`. It is there while a token has a value in
// it, so there is no list of modes to fall out of step. A frame is drawn in the mode its `mode`
// style names, and a token with no value in it keeps its default.

export const DARK = "dark"
/** What a frame in another mode's frame says to be drawn with the tokens' default values. */
export const DEFAULT_MODE = "default"
/** The most modes a design has, `dark` among them. */
export const MODE_LIMIT = 12

const MODE_NAME = /^[a-z][a-z0-9-]{0,39}$/u
export const isModeName = (name: string): boolean => MODE_NAME.test(name) && name !== DEFAULT_MODE

/** A token's own value in a mode; undefined when it keeps its default there. */
export const valueIn = (token: Tokened, mode: string): string | undefined =>
	mode === DARK
		? token.dark
		: token.modes !== undefined && Object.hasOwn(token.modes, mode)
			? token.modes[mode]
			: undefined

/** The design's modes, dark first. */
export const modesOf = (tokens: ReadonlyArray<Tokened>): ReadonlyArray<string> => [
	DARK,
	...[...new Set(tokens.flatMap((token) => Object.keys(token.modes ?? {})))].toSorted(),
]

/** Values by mode, null taking one away, as an edit of a token says them. */
export const saidByMode = (values: Readonly<Record<string, string | null>>) => {
	const { [DARK]: dark, ...modes } = values
	return {
		...(dark !== undefined && { dark }),
		...(Object.keys(modes).length > 0 && { modes }),
	}
}

/** A token's values by mode once an edit has set some: what it says nothing of stays. */
export const valuesAfter = (
	held: Tokened | undefined,
	said: {
		readonly dark?: string | null | undefined
		readonly modes?: Readonly<Record<string, string | null>> | undefined
	},
): Pick<Tokened, "dark" | "modes"> => {
	const dark = said.dark === undefined ? held?.dark : (said.dark ?? undefined)
	const modes = Object.entries({ ...held?.modes, ...said.modes })
		.flatMap(([mode, value]) => (value === null ? [] : [[mode, value] as const]))
		.toSorted(([one], [other]) => (one < other ? -1 : 1))
	return {
		...(dark !== undefined && { dark }),
		...(modes.length > 0 && { modes: Object.fromEntries(modes) }),
	}
}

export const sameModes = (one: Tokened["modes"], other: Tokened["modes"]): boolean => {
	const names = Object.keys(one ?? {})
	return (
		names.length === Object.keys(other ?? {}).length &&
		names.every((name) => one?.[name] === other?.[name])
	)
}

// Rebind aliases alongside their targets. CSS resolves each variable where it is defined.
export const tokensInMode = (
	tokens: ReadonlyArray<Tokened>,
	mode: string | undefined,
): ReadonlyArray<Tokened> =>
	mode === undefined || mode === DEFAULT_MODE
		? tokens
		: tokens.map((token) => {
				const value = valueIn(token, mode)
				return value === undefined ? token : { ...token, value }
			})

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
	["transition-timing-function", ["easing"]],
	["animation-timing-function", ["easing"]],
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
