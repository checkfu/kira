import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"

// `.attrs(...)` sets `class` whole. Styles given to a kit button that way take the place of the
// button's own, and the browser draws its grey one. They go in the button's `style`.

const SOURCE = join(import.meta.dirname, "../src")

/** Where the bracket that opens just before `from` closes. */
const closing = (text: string, from: number): number => {
	let depth = 1
	let at = from
	while (depth > 0 && at < text.length) {
		depth += text[at] === "(" ? 1 : text[at] === ")" ? -1 : 0
		at += 1
	}
	return at
}

/** The lines where a kit button is given its styles by `.attrs`. */
const replaced = (text: string): ReadonlyArray<number> =>
	[...text.matchAll(/\bButton(?:Link)?\(h,/g)].flatMap((found) => {
		let at = closing(text, found.index + found[0].length)
		for (;;) {
			const call = /^\s*\.(\w+)\(/.exec(text.slice(at))
			if (call === null) {
				return []
			}
			const end = closing(text, at + call[0].length)
			if (
				call[1] === "attrs" &&
				/^(?:sx\(|\{[^]*\.\.\.sx\()/.test(text.slice(at + call[0].length, end))
			) {
				return [text.slice(0, found.index).split("\n").length]
			}
			at = end
		}
	})

test("the check sees styles given by attrs, and not those given as style", () => {
	expect(replaced('Button(h, { size: "sm" }).attrs(sx(styles.more))')).toEqual([1])
	expect(replaced('Button(h, {})\n.attrs({ title: "a", ...sx(styles.bell) })')).toEqual([1])
	expect(replaced('Button(h, { style: styles.more }).attrs({ title: "a" })')).toEqual([])
})

test("no kit button loses its own look to styles given by attrs", () => {
	const lost = readdirSync(SOURCE, { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".ts"))
		.flatMap((file) =>
			replaced(readFileSync(join(SOURCE, file), "utf8")).map((line) => `${file}:${line}`),
		)
	expect(lost).toEqual([])
})
