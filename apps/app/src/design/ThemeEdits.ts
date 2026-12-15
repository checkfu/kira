import type { CanvasEdited } from "@kira/board/Designs"
import { TEXT_STYLE_PARTS } from "@kira/board/Canvas"
import { renamedIn, spelledOut, TOKEN_KINDS } from "@kira/board/TokenKinds"
import type { TokenKind } from "@kira/board/TokenKinds"
import type { Themed, ThemedText } from "@kira/board/ThemeCss"
import type { Change } from "./DesignPageRead.ts"
import { nextToken } from "./Layers.ts"
import { wordsSet } from "./TextParts.ts"

// What the Theme tab's buttons and fields do to the design, as edits.

type Design = Pick<CanvasEdited, "pages" | "layers" | "tokens" | "textStyles">

/** The edit that makes a token of a kind, with a name and a value to be changed in place. */
export const tokenAdded = (
	tokens: ReadonlyArray<{ readonly name: string }>,
	kind: TokenKind,
): ReadonlyArray<Change> =>
	TOKEN_KINDS.flatMap((each) =>
		each.kind === kind
			? [{ _tag: "SetToken" as const, token: nextToken(tokens, each.prefix), value: each.first }]
			: [],
	)

/** The edit that makes another token with a token's value, named after it. */
export const tokenCopied = (
	tokens: ReadonlyArray<Themed>,
	name: string,
	/** the names there are, those on their way among them */
	taken: ReadonlyArray<{ readonly name: string }>,
): ReadonlyArray<Change> => {
	const token = tokens.find((each) => each.name === name)
	return token === undefined
		? []
		: [
				{
					_tag: "SetToken",
					token: nextToken(taken, name.replace(/-\d+$/u, "")),
					value: token.value,
					description: token.description ?? "",
				},
			]
}

/** The edits that give the design a theme's tokens: those it has not, or has as something else. */
export const themePasted = (
	tokens: ReadonlyArray<Themed>,
	theme: ReadonlyArray<Themed>,
): ReadonlyArray<Change> => {
	const had = new Map(tokens.map((token) => [token.name, token]))
	return theme.flatMap(({ name, value, description }): ReadonlyArray<Change> => {
		const was = had.get(name)
		return was?.value === value && (description ?? was.description) === was.description
			? []
			: [
					{
						_tag: "SetToken",
						token: name,
						value,
						// a theme that says nothing of a token leaves what is said of it here
						...(description !== undefined && { description }),
					},
				]
	})
}

/** The edits that give the design a theme's text styles: those it has not, or has as something else. */
export const textStylesPasted = (
	styles: ReadonlyArray<ThemedText>,
	theme: ReadonlyArray<ThemedText>,
): ReadonlyArray<Change> => {
	const had = new Map(styles.map((style) => [style.name, style]))
	return theme.flatMap(({ name, ...value }): ReadonlyArray<Change> => {
		const was = had.get(name)
		return was !== undefined && TEXT_STYLE_PARTS.every((part) => was[part] === value[part])
			? []
			: [{ _tag: "SetTextStyle", style: name, value }]
	})
}

/** The edits that have everything in the design but the token itself say what `now` makes of it. */
const restated = (
	design: Design,
	token: string,
	now: (css: string) => string,
): ReadonlyArray<Change> => [
	...design.tokens.flatMap((each): ReadonlyArray<Change> => {
		const value = now(each.value)
		return each.deleted || each.name === token || value === each.value
			? []
			: [{ _tag: "SetToken", token: each.name, value }]
	}),
	// a text style first: it writes its texts' type itself, and they go on using it
	...design.textStyles.flatMap(({ name, deleted, ...style }): ReadonlyArray<Change> => {
		const value = {
			fontFamily: now(style.fontFamily),
			fontSize: now(style.fontSize),
			fontWeight: now(style.fontWeight),
			lineHeight: now(style.lineHeight),
			letterSpacing: now(style.letterSpacing),
		}
		return deleted || TEXT_STYLE_PARTS.every((part) => value[part] === style[part])
			? []
			: [{ _tag: "SetTextStyle", style: name, value }]
	}),
	...design.pages.flatMap((page): ReadonlyArray<Change> => {
		const value = now(page.background ?? "")
		return page.deleted || value === (page.background ?? "")
			? []
			: [{ _tag: "SetPage", page: page.id, slot: "background", value }]
	}),
	...design.layers.flatMap((layer): ReadonlyArray<Change> => {
		const runs = layer.runs?.map((run) => ({
			...run,
			styles: Object.fromEntries(
				Object.entries(run.styles).map(([prop, value]) => [prop, now(value)] as const),
			),
		}))
		return [
			...Object.entries(layer.styles).flatMap(([prop, value]) =>
				now(value) === value
					? []
					: [{ _tag: "SetStyle" as const, layer: layer.id, prop, value: now(value) }],
			),
			...(JSON.stringify(runs) === JSON.stringify(layer.runs)
				? []
				: [wordsSet(layer.id, { content: layer.content, runs })]),
		]
	}),
]

/**
 * The edit that gives a token another name: the token under it, everything in the design that
 * named the old one naming the new, and the old one gone, as one undo.
 */
export const tokenRenamed = (design: Design, from: string, to: string): ReadonlyArray<Change> => {
	const token = design.tokens.find((each) => each.name === from && !each.deleted)
	return token === undefined
		? []
		: [
				{
					_tag: "SetToken",
					token: to,
					value: token.value,
					description: token.description ?? "",
				},
				...restated(design, from, (css) => renamedIn(css, from, to)),
				{ _tag: "SetToken", token: from, value: null },
			]
}

/** The edit that takes a token away: what named it looks as it did, with the value as its own. */
export const tokenDeleted = (design: Design, name: string): ReadonlyArray<Change> => {
	const token = design.tokens.find((each) => each.name === name && !each.deleted)
	return token === undefined
		? []
		: [
				...restated(design, name, (css) => spelledOut(css, name, token.value)),
				{ _tag: "SetToken", token: name, value: null },
			]
}
