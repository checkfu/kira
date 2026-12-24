import type { Drawn } from "./CanvasHtml.ts"
import type { OptionChange, PropDef, Token } from "./Canvas.ts"
import type { Themed } from "./ThemeCss.ts"
import { renamedIn, sameModes } from "./TokenKinds.ts"

// The tokens a drawing brings, among those the design has. One the design has by that name and value
// is that one. One it has as something else keeps its value there, and what is drawn uses another,
// named after it: a drawing never changes what is drawn already.

const same = (one: Themed, other: Themed): boolean =>
	one.value === other.value && one.dark === other.dark && sameModes(one.modes, other.modes)

interface TokensBrought {
	/** the tokens to make */
	readonly made: ReadonlyArray<Themed>
	/** the name each token of the drawing goes by in the design */
	readonly named: ReadonlyMap<string, string>
}

/** What a drawing's tokens are among those the design has. */
export const tokensBrought = (
	held: ReadonlyArray<Token>,
	brought: ReadonlyArray<Themed>,
): TokensBrought => {
	const by = new Map<string, Themed>(held.map((token) => [token.name, token]))
	const named = new Map<string, string>()
	const made: Array<Themed> = []
	// a token that names others is told apart once they have the names they go by
	const waiting = new Map(brought.map((token) => [token.name, token]))
	const settle = (token: Themed): void => {
		waiting.delete(token.name)
		const said = JSON.stringify([token.value, token.dark, token.modes])
		for (const other of waiting.values()) {
			if (renamedIn(said, other.name, `${other.name}-`) !== said) {
				settle(other)
			}
		}
		const now = inNames(token, named)
		let name = token.name
		for (let at = 2; ; at += 1) {
			const there = by.get(name)
			if (there === undefined) {
				by.set(name, now)
				made.push({ ...now, name })
				break
			}
			if (same(there, now)) {
				break
			}
			name = `${token.name}-${at}`
		}
		named.set(token.name, name)
	}
	for (const token of brought) {
		if (waiting.has(token.name)) {
			settle(token)
		}
	}
	return { made, named }
}

/** CSS with each token it names called what it goes by in the design. */
export const renamer = (named: ReadonlyMap<string, string>) => {
	const changed = [...named].filter(([from, to]) => from !== to)
	return (css: string): string =>
		// by way of a name no token has, so one taking another's old name is not renamed twice
		changed.reduce(
			(now, [, to], at) => now.replaceAll(`var(--${at}_`, `var(--${to}`),
			changed.reduce((now, [from], at) => renamedIn(now, from, `${at}_`), css),
		)
}

const inNames = (token: Themed, named: ReadonlyMap<string, string>): Themed => {
	const css = renamer(named)
	return {
		...token,
		value: css(token.value),
		...(token.dark !== undefined && { dark: css(token.dark) }),
		...(token.modes !== undefined && {
			modes: Object.fromEntries(
				Object.entries(token.modes).map(([mode, value]) => [mode, css(value)]),
			),
		}),
	}
}

/** What is drawn, naming the design's tokens. */
export const drawnWith = (
	drawn: ReadonlyArray<Drawn>,
	named: ReadonlyMap<string, string>,
): ReadonlyArray<Drawn> => {
	if ([...named].every(([from, to]) => from === to)) {
		return drawn
	}
	const css = renamer(named)
	const styled = (styles: Readonly<Record<string, string>>) =>
		Object.fromEntries(Object.entries(styles).map(([prop, value]) => [prop, css(value)]))
	const changed = (parts: Readonly<Record<string, typeof OptionChange.Type>>) =>
		Object.fromEntries(
			Object.entries(parts).map(([path, change]) => [
				path,
				{ ...change, ...(change.styles !== undefined && { styles: styled(change.styles) }) },
			]),
		)
	const taken = (def: PropDef): PropDef =>
		def._tag === "Choice"
			? {
					...def,
					options: def.options.map((option) => ({ ...option, parts: changed(option.parts) })),
				}
			: def
	const each = (layer: Drawn): Drawn => ({
		...layer,
		...(layer.defs !== undefined && { defs: layer.defs.map(taken) }),
		styles: new Map([...layer.styles].map(([prop, value]) => [prop, css(value)])),
		content: layer.kind === "vector" ? css(layer.content) : layer.content,
		...(layer.runs !== undefined && {
			runs: layer.runs.map((run) => ({ ...run, styles: styled(run.styles) })),
		}),
		inside: layer.inside.map(each),
		...(layer.instance !== undefined && {
			instance: {
				...layer.instance,
				...(layer.instance.overrides !== undefined && {
					overrides: changed(layer.instance.overrides),
				}),
				...(layer.instance.slots !== undefined && {
					slots: layer.instance.slots.map((slot) => ({ ...slot, inside: slot.inside.map(each) })),
				}),
			},
		}),
	})
	return drawn.map(each)
}
