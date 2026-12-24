import type { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { coloured, languageOf } from "./domain/Syntax.ts"
import type { Token } from "./domain/Syntax.ts"
import { sx } from "./Sx.ts"
import { syntax } from "./tokens.stylex.ts"

const styles = stylex.create({
	comment: { color: syntax.comment },
	string: { color: syntax.string },
	number: { color: syntax.number },
	keyword: { color: syntax.keyword },
	type: { color: syntax.type },
	function: { color: syntax.function },
	property: { color: syntax.property },
})

/**
 * A text's words, its tokens in colour, to put inside a `pre` or `code`. The words are the same with
 * and without: what is copied, found or read aloud never changes.
 *
 *   h.code.children(...CodeText(h, text, coloured(text, "script").tokens))
 */
export const CodeText = <M>(h: Html.H<M>, text: string, tokens: ReadonlyArray<Token>) => {
	const out = []
	let at = 0
	for (const { from, to, kind } of tokens) {
		if (from > at) {
			out.push(text.slice(at, from))
		}
		out.push(h.span.attrs(sx(styles[kind])).children(text.slice(from, to)))
		at = to
	}
	if (at < text.length) {
		out.push(text.slice(at))
	}
	return out
}

/** A fenced block's words, in the colours of the language its fence names; plain where it names none we read. */
export const FencedText = <M>(h: Html.H<M>, text: string, fence: string | undefined) => {
	const language = languageOf(fence ?? "")
	return CodeText(h, text, language === null ? [] : coloured(text, language).tokens)
}
