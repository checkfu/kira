import { kindOf, resolved } from "@kira/board/TokenKinds"
import type { TokenKind, Tokened } from "@kira/board/TokenKinds"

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
