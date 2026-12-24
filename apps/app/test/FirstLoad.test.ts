import { existsSync, readFileSync } from "node:fs"
import { dirname, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { assert, describe, it } from "vitest"

// What every visit waits for is what `entry.ts` imports, and all that those files import. A page
// made lazy (LazyPage.ts) is back in it as soon as one other file imports it, and nothing else says
// so. SEEN: a new page's calls were in the page's own file, and brought the bot chat along.

const SRC = fileURLToPath(new URL("../src", import.meta.url))

/** An import or a re-export that stays once types are erased, and the file or package it names. */
const IMPORTED = /^(?:import|export)\s+(?!type\b)(?:[^;"']*?\bfrom\s+)?["']([^"']+)["']/gmu

/** Every file the first load has, each with the file that first brought it, and the packages. */
const firstLoad = () => {
	const from = new Map<string, string>([["entry.ts", ""]])
	const packages = new Map<string, string>()
	for (const file of from.keys()) {
		for (const [, name = ""] of readFileSync(resolve(SRC, file), "utf8").matchAll(IMPORTED)) {
			if (!name.startsWith(".")) {
				packages.set(name, file)
				continue
			}
			const path = resolve(SRC, dirname(file), name)
			const found = relative(SRC, path)
			if (path.endsWith(".ts") && existsSync(path) && !from.has(found)) {
				from.set(found, file)
			}
		}
	}
	return { from, packages }
}

/** The files asked for with `import()` as a page or a part of one: `lazyPage("X", () => import("./X.ts")…`. */
const lazies = (file: string) =>
	[...readFileSync(resolve(SRC, file), "utf8").matchAll(/\bimport\("(\.[^"]+)"\)/gu)].map(
		([, name = ""]) => relative(SRC, resolve(SRC, dirname(file), name)),
	)

describe("the first load", () => {
	const { from, packages } = firstLoad()

	it("has no page or part that is fetched when it is opened", () => {
		const asked = [...from.keys()].flatMap(lazies)
		assert.isAbove(asked.length, 30, "the lazy pages are found")
		assert.deepStrictEqual(
			asked.flatMap((file) => (from.has(file) ? [`${file} is imported by ${from.get(file)}`] : [])),
			[],
		)
	})

	it("has no canvas, terminal or zip, no Markdown, no diff and no colours of code", () => {
		assert.deepStrictEqual(
			[...from].filter(([file]) =>
				/canvas\/Viewport|\/(?:Prose|Diff|CodeText|Syntax)\.ts$/u.test(
					file.replace("components/domain/Diff.ts", ""),
				),
			),
			[],
		)
		assert.deepStrictEqual(
			[...packages.keys()].filter((name) => /xterm|fflate|fzstd/u.test(name)),
			[],
		)
	})
})
