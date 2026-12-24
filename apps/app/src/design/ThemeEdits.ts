import { TEXT_STYLE_PARTS } from "@kira/board/Canvas"
import { sameModes, TOKEN_KINDS, valuesAfter } from "@kira/board/TokenKinds"
import type { TokenKind } from "@kira/board/TokenKinds"
import type { Themed, ThemedText } from "@kira/board/ThemeCss"
import type { Change } from "./DesignPageRead.ts"
import { nextToken } from "./Layers.ts"

// What the Theme tab's buttons and fields do to the design, as edits.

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
					...(token.dark !== undefined && { dark: token.dark }),
					...(token.modes !== undefined && { modes: token.modes }),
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
	return theme.flatMap(({ name, value, dark, modes, description }): ReadonlyArray<Change> => {
		const was = had.get(name)
		return was?.value === value &&
			(dark ?? was.dark) === was.dark &&
			sameModes(valuesAfter(was, { modes }).modes, was.modes) &&
			(description ?? was.description) === was.description
			? []
			: [
					{
						_tag: "SetToken",
						token: name,
						value,
						// a theme that says nothing of a token leaves what is said of it here
						...(dark !== undefined && { dark }),
						...(modes !== undefined && { modes }),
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
