import { isModeName, modesOf, saidByMode, valueIn, valuesAfter } from "./TokenKinds.ts"
import {
	checkStyle,
	checkTokenValue,
	TEXT_STYLE_PARTS,
	TEXT_STYLE_PROPS,
	TOKEN_NAME,
} from "./Canvas.ts"
import type { TextStyleValue } from "./Canvas.ts"

// A design's tokens and text styles as a style sheet's theme, to copy into a project, and read back from one.

/** A token as a theme says it: its name, what it is, and what it is for, when that is said. */
export interface Themed {
	readonly name: string
	readonly value: string
	readonly dark?: string | undefined
	readonly modes?: Readonly<Record<string, string>> | undefined
	readonly description?: string | undefined
}

/** A text style as a theme says it. */
export interface ThemedText extends TextStyleValue {
	readonly name: string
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

/**
 * The tokens as one `@theme` block, each with what it is for in a comment after it, then each text
 * style as a class of its own, `type-` and its name: a theme's own `--text-` names hold no family,
 * and could be a token's.
 */
export const themeCss = (
	tokens: ReadonlyArray<Themed>,
	styles: ReadonlyArray<ThemedText> = [],
): string =>
	[
		"@theme {",
		...tokens.map(({ name, value, description = "" }) => {
			const words = describedAs(description)
			return `  --${name}: ${value};${words === "" ? "" : ` /* ${words} */`}`
		}),
		"}",
		...modesOf(tokens).flatMap((mode) => {
			const values = tokens.flatMap((token) => {
				const value = valueIn(token, mode)
				return value === undefined ? [] : [`  --${token.name}: ${value};`]
			})
			return values.length === 0 ? [] : ["", `[data-theme="${mode}"] {`, ...values, "}"]
		}),
		...styles.flatMap((style) => [
			"",
			`@utility type-${style.name} {`,
			...TEXT_STYLE_PARTS.map((part) => `  ${TEXT_STYLE_PROPS[part]}: ${style[part]};`),
			"}",
		]),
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

const TEXT_STYLE = /@utility\s+type-([\w-]+)\s*\{/gu
const SET = /(?:^|;)\s*([a-z-]+)\s*:\s*([^;]*?)\s*(?=;|$)/gu

/** The text style a `type-` class is, once it says every part of one. */
const textIn = (name: string, block: string): ThemedText | undefined => {
	const said = new Map(
		[...block.matchAll(SET)].map(([, prop = "", value = ""]) => [prop, value] as const),
	)
	const part = (key: keyof TextStyleValue) => said.get(TEXT_STYLE_PROPS[key]) ?? ""
	return TOKEN_NAME.test(name) &&
		TEXT_STYLE_PARTS.every((key) => checkStyle(TEXT_STYLE_PROPS[key], part(key)))
		? {
				name,
				fontFamily: part("fontFamily"),
				fontSize: part("fontSize"),
				fontWeight: part("fontWeight"),
				lineHeight: part("lineHeight"),
				letterSpacing: part("letterSpacing"),
			}
		: undefined
}

/** What a style sheet says of a theme. */
interface ThemeRead {
	readonly tokens: ReadonlyArray<Themed>
	readonly styles: ReadonlyArray<ThemedText>
	/** how many names no token can be */
	readonly skipped: number
}

/**
 * The text styles a style sheet's `type-` classes are, and the tokens its `@theme` and `:root` blocks define, or, with neither, those it is a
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
	for (const block of said.matchAll(/\[data-theme="([^"]*)"\]\s*\{/gu)) {
		const mode = block[1] ?? ""
		if (!isModeName(mode)) {
			continue
		}
		for (const [, name = "", value = ""] of directly(said, block.index + block[0].length).matchAll(
			DECLARED,
		)) {
			const token = found.get(name)
			if (token !== undefined && checkTokenValue(value)) {
				found.set(name, { ...token, ...valuesAfter(token, saidByMode({ [mode]: value })) })
			}
		}
	}
	const classes = [...said.matchAll(TEXT_STYLE)].map((each) =>
		textIn(each[1] ?? "", directly(said, each.index + each[0].length)),
	)
	const styles = new Map(
		classes.flatMap((style) => (style === undefined ? [] : [[style.name, style] as const])),
	)
	return {
		tokens: [...found.values()],
		styles: [...styles.values()],
		skipped:
			[...skipped].filter((name) => !found.has(name)).length +
			classes.filter((style) => style === undefined).length,
	}
}
