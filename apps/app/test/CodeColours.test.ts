import { readFileSync } from "node:fs"
import { assert, it } from "vitest"

// Code is read on every ground it stands on: the page, a well, a diff's added and removed lines, and
// the marks of the words that changed in them, which are the darkest.

const COMPONENTS = new URL("../src/ui/uicontext/components/", import.meta.url)
const source = (file: string) => readFileSync(new URL(file, COMPONENTS), "utf8")

type Rgb = readonly [number, number, number]
const rgb = (hex: string): Rgb => [
	Number.parseInt(hex.slice(1, 3), 16) / 255,
	Number.parseInt(hex.slice(3, 5), 16) / 255,
	Number.parseInt(hex.slice(5, 7), 16) / 255,
]
const over = (top: Rgb, ground: Rgb, share: number): Rgb => [
	top[0] * share + ground[0] * (1 - share),
	top[1] * share + ground[1] * (1 - share),
	top[2] * share + ground[2] * (1 - share),
]
const light = (part: number) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4)
const luminance = ([r, g, b]: Rgb) => 0.2126 * light(r) + 0.7152 * light(g) + 0.0722 * light(b)
const contrast = (one: Rgb, other: Rgb) => {
	const [low = 0, high = 0] = [luminance(one), luminance(other)].toSorted((a, b) => a - b)
	return (high + 0.05) / (low + 0.05)
}

/** The colours of one group of the tokens, by name, each light then dark. */
const group = (name: string) => {
	const [, body = ""] =
		new RegExp(`const ${name} = stylex.defineVars\\(\\{([^}]*)\\}`, "u").exec(
			source("tokens.stylex.ts"),
		) ?? []
	return new Map(
		[...body.matchAll(/(\w+): "light-dark\((#[\da-f]{6}), (#[\da-f]{6})\)"/gu)].map(
			([, key = "", day = "", night = ""]) => [key, [rgb(day), rgb(night)]] as const,
		),
	)
}
/** How much of its colour one of the diff's grounds has. */
const share = (style: string) => {
	const [, percent] =
		new RegExp(`${style}: \\{\\s*backgroundColor: .color-mix\\(in srgb, \\S+ (\\d+)%`, "u").exec(
			source("Diff.ts"),
		) ?? []
	assert.isDefined(percent, style)
	return Number(percent) / 100
}

it("reads at 4.5 to 1 or better on every ground, light and dark", () => {
	const colour = group("color")
	const code = group("syntax")
	assert.strictEqual(code.size, 7)
	const poor: Array<string> = []
	for (const theme of [0, 1] as const) {
		const of = (name: string) => colour.get(name)?.[theme] ?? assert.fail(name)
		for (const base of ["app", "panel", "raised"].map(of)) {
			const added = over(of("success"), base, share("added"))
			const removed = over(of("danger"), base, share("removed"))
			const grounds = {
				base,
				added,
				removed,
				addedWord: over(of("success"), added, share("addedWord")),
				removedWord: over(of("danger"), removed, share("removedWord")),
			}
			for (const [kind, pair] of code) {
				for (const [name, ground] of Object.entries(grounds)) {
					const found = contrast(pair[theme], ground)
					if (found < 4.5) {
						poor.push(`${kind} on ${name}, ${theme === 0 ? "light" : "dark"}: ${found.toFixed(2)}`)
					}
				}
			}
		}
	}
	assert.deepStrictEqual(poor, [])
})
