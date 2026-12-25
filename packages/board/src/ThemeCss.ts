import { isModeName, modesOf, saidByMode, valueIn, valuesAfter } from "./TokenKinds.ts"
import {
	checkStyle,
	checkTokenValue,
	TEXT_STYLE_PARTS,
	TEXT_STYLE_PROPS,
	TOKEN_NAME,
} from "./Canvas.ts"
import type { TextStyleValue } from "./Canvas.ts"
import { nextAt } from "./NextAt.ts"
import { upToLast } from "./UpToLast.ts"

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

/**
 * What is directly in each block of a style sheet, by where what is in it starts: what is in blocks
 * within it (`@keyframes`) is left out. Every letter is read once, however deep the blocks go.
 */
const directlyIn = (css: string): ReadonlyMap<number, string> => {
	const blocks = new Map<number, string>()
	const open: Array<{ readonly from: number; kept: string }> = []
	let from = 0
	for (const { index } of css.matchAll(/[{}]/gu)) {
		const inside = open.at(-1)
		if (inside !== undefined) {
			inside.kept += css.slice(from, index)
		}
		from = index + 1
		if (css[index] === "{") {
			open.push({ from, kept: "" })
		} else if (inside !== undefined) {
			open.pop()
			blocks.set(inside.from, inside.kept)
			const around = open.at(-1)
			if (around !== undefined) {
				around.kept += ";"
			}
		}
	}
	// what is never closed goes on to the end
	const last = open.at(-1)
	if (last !== undefined) {
		last.kept += css.slice(from)
	}
	for (const each of open) {
		blocks.set(each.from, each.kept)
	}
	return blocks
}

// In each, an end that is missing is matched as missing: the same words are not begun on again.
const BLOCK = /(?:@theme[^{;]*|:root\s*)(\{)?/gu
const DECLARED = /--([\w-]+)(?:\s*(:)([^;]*);?)?/gu
const REMARK = /[^\S\n]*\/\*/uy
/** A comment that is not one after a value on its own line says nothing of a token. */
const LOOSE = /\/\*(?<=(?:^|[{}\n])\s*\/\*)[\s\S]*?\*\//gu

interface Declared {
	readonly name: string
	readonly value: string
	/** the comment after it on its line */
	readonly words: string | undefined
}

/** The custom properties a block sets, in order. */
const declaredIn = (block: string): ReadonlyArray<Declared> => {
	const all: Array<Declared> = []
	const remarkEnds = nextAt(block, /\*\//gu)
	DECLARED.lastIndex = 0
	for (let found = DECLARED.exec(block); found !== null; found = DECLARED.exec(block)) {
		const [, name = "", colon, value = ""] = found
		if (colon === undefined) {
			continue
		}
		REMARK.lastIndex = DECLARED.lastIndex
		const from = REMARK.test(block) ? REMARK.lastIndex : undefined
		const to = from === undefined ? Number.POSITIVE_INFINITY : remarkEnds(from)
		const words = from !== undefined && to < block.length ? block.slice(from, to) : undefined
		if (words !== undefined) {
			DECLARED.lastIndex = to + 2
		}
		all.push({ name, value: value.trim(), words })
	}
	return all
}

const TEXT_STYLE = /@utility\s+type-([\w-]+)\s*\{/gu
const SET = /(?:^|;)\s*([a-z-]+)\s*:([^;]*)/gu

/** The text style a `type-` class is, once it says every part of one. */
const textIn = (name: string, block: string): ThemedText | undefined => {
	const said = new Map(
		[...block.matchAll(SET)].map(([, prop = "", value = ""]) => [prop, value.trim()] as const),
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
	const said = upToLast(css.replaceAll("\r\n", "\n"), "*/", (head) => head.replaceAll(LOOSE, ""))
	const inside = directlyIn(said)
	const blocks = [...said.matchAll(BLOCK)].flatMap((block) =>
		block[1] === undefined ? [] : [inside.get(block.index + block[0].length) ?? ""],
	)
	const found = new Map<string, Themed>()
	const skipped = new Set<string>()
	for (const block of blocks.length === 0 ? (said.includes("{") ? [] : [said]) : blocks) {
		for (const { name, value: written, words } of declaredIn(block)) {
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
		for (const { name, value } of declaredIn(inside.get(block.index + block[0].length) ?? "")) {
			const token = found.get(name)
			if (token !== undefined && checkTokenValue(value)) {
				found.set(name, { ...token, ...valuesAfter(token, saidByMode({ [mode]: value })) })
			}
		}
	}
	const classes = [...said.matchAll(TEXT_STYLE)].map((each) =>
		textIn(each[1] ?? "", inside.get(each.index + each[0].length) ?? ""),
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
