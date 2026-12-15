import { checkTokenValue, TOKEN_NAME } from "./Canvas.ts"

// A design's tokens as a style sheet's theme, to copy into a project, and read back from one.

/** A token as a theme says it: its name, what it is, and what it is for, when that is said. */
export interface Themed {
	readonly name: string
	readonly value: string
	readonly description?: string | undefined
}

/** How long what a token is for may be. */
export const DESCRIPTION_LIMIT = 300

/** What a token is for, as it is kept: one line, and nothing that would end a comment. */
export const describedAs = (words: string): string =>
	words
		.replaceAll(/\*\/|\/\*/gu, " ")
		.replaceAll(/\s+/gu, " ")
		.trim()
		.slice(0, DESCRIPTION_LIMIT)
		.trim()

/** The tokens as one `@theme` block, each with what it is for in a comment after it. */
export const themeCss = (tokens: ReadonlyArray<Themed>): string =>
	[
		"@theme {",
		...tokens.map(({ name, value, description = "" }) => {
			const words = describedAs(description)
			return `  --${name}: ${value};${words === "" ? "" : ` /* ${words} */`}`
		}),
		"}",
	].join("\n")

/** What is directly in a block, what is in blocks within it (`@keyframes`) left out. */
const directly = (css: string, from: number): string => {
	let depth = 1
	let kept = ""
	for (const char of css.slice(from)) {
		depth += char === "{" ? 1 : char === "}" ? -1 : 0
		if (depth === 0) {
			return kept
		}
		if (depth === 1) {
			kept += char === "}" ? ";" : char
		}
	}
	return kept
}

const BLOCK = /(?:@theme[^{;]*|:root\s*)\{/gu
const DECLARED = /--([\w-]+)\s*:\s*([^;]*?)\s*(?:;|$)(?:[^\S\n]*\/\*([\s\S]*?)\*\/)?/gu
/** A comment that is not one after a value on its own line says nothing of a token. */
const LOOSE = /(?<=(?:^|[{}\n])\s*)\/\*[\s\S]*?\*\//gu

interface ThemeRead {
	readonly tokens: ReadonlyArray<Themed>
	readonly skipped: number
}

/**
 * The tokens a style sheet's `@theme` and `:root` blocks define, or, with neither, those it is a
 * bare list of; the last said of a name wins. What no token can be is counted, not taken.
 */
export const readTheme = (css: string): ThemeRead => {
	const said = css.replaceAll("\r\n", "\n").replaceAll(LOOSE, "")
	const blocks = [...said.matchAll(BLOCK)].map((block) =>
		directly(said, block.index + block[0].length),
	)
	const found = new Map<string, Themed>()
	const skipped = new Set<string>()
	for (const block of blocks.length === 0 ? (said.includes("{") ? [] : [said]) : blocks) {
		for (const [, name = "", written = "", words] of block.matchAll(DECLARED)) {
			const value = written.replaceAll(/\s+/gu, " ")
			if (!TOKEN_NAME.test(name) || !checkTokenValue(value)) {
				skipped.add(name)
				continue
			}
			const description = words === undefined ? "" : describedAs(words)
			found.set(name, { name, value, ...(description !== "" && { description }) })
		}
	}
	return {
		tokens: [...found.values()],
		skipped: [...skipped].filter((name) => !found.has(name)).length,
	}
}
