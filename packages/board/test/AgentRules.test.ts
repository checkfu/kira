import { existsSync, readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// The agents' rules are a short file in the repo, so that they are read and versioned: it stays
// short, and it never names a file that is not there.

const ROOT = new URL("../../../", import.meta.url)
const rules = readFileSync(new URL("AGENTS.md", ROOT), "utf8")

describe("AGENTS.md", () => {
	it("is under 40 lines, so that only what no check enforces is in it", () => {
		assert.isBelow(rules.trimEnd().split("\n").length, 40)
	})

	it("names only files and folders that are there", () => {
		const named = [...rules.matchAll(/`([A-Za-z0-9_./-]+\/[A-Za-z0-9_./-]*)`/gu)].flatMap(
			(match) => {
				const path = match[1] ?? ""
				// a command's argument or a module path is not a file of this repository
				return path.startsWith("bun") || path.includes("<") ? [] : [path]
			},
		)
		assert.isAbove(named.length, 0)
		const missing = named.filter((path) => !existsSync(new URL(path, ROOT)))
		assert.deepStrictEqual(missing, [])
	})

	it("leads with the commands the gate runs, which the root package has", () => {
		const scripts = JSON.parse(readFileSync(new URL("package.json", ROOT), "utf8")).scripts
		for (const script of ["check", "format:check", "lint", "typecheck", "test", "dev"]) {
			assert.include(rules, script)
			assert.isString(scripts[script])
		}
	})
})
