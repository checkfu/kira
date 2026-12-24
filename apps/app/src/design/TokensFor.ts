import { DARK, DEFAULT_MODE, kindOf, modesOf, resolved, valueIn } from "@kira/board/TokenKinds"
import type { TokenKind, Tokened } from "@kira/board/TokenKinds"

/** A mode as a person reads it: a name they gave stays as they wrote it. */
export const modeName = (mode: string): string =>
	mode === DARK ? "Dark" : mode === DEFAULT_MODE ? "Default" : mode

/** The modes worth offering to look at: none until a token has a value in one. */
export const modesShown = (tokens: ReadonlyArray<Tokened>): ReadonlyArray<string> => {
	const used = modesOf(tokens).filter((mode) =>
		tokens.some((token) => valueIn(token, mode) !== undefined),
	)
	return used.length === 0 ? [] : [DEFAULT_MODE, ...used]
}

/** The tokens of these kinds, the kinds in their order, each with what it comes to. */
export const tokensFor = (
	kinds: ReadonlyArray<TokenKind>,
	tokens: ReadonlyArray<Tokened>,
): ReadonlyArray<Tokened> =>
	kinds.flatMap((kind) =>
		tokens.flatMap((token) =>
			kindOf(token, tokens) === kind
				? [{ name: token.name, value: resolved(token.value, tokens) }]
				: [],
		),
	)
