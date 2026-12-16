import { assert, describe, it } from "@effect/vitest"
import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { AGENTS_SERVICE } from "../src/AgentsPin.ts"

// The README and .env.example say nothing the code does not already say: the release is the
// pinned one, and every key is one the code reads and the README explains.

const inRepo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url))
const read = (path: string) => readFileSync(inRepo(path), "utf8")

const sourceFiles = ["apps", "packages"].flatMap((group) =>
	readdirSync(inRepo(group)).flatMap((member) =>
		readdirSync(inRepo(`${group}/${member}/src`), { recursive: true, encoding: "utf8" })
			.filter((file) => file.endsWith(".ts"))
			.map((file) => `${group}/${member}/src/${file}`),
	),
)

describe("the README and .env.example", () => {
	it("name the release of the agents' service the code is pinned to", () => {
		const said = /\[Checkfu\]\([^)]*\) `(\d+\.\d+\.\d+)\+`/u.exec(read("README.md"))?.[1]
		assert.strictEqual(said, AGENTS_SERVICE.release.replace(/^v/u, ""))
	})

	it("hold nothing in .env.example but keys, each read by the code and explained in the README", () => {
		const lines = read(".env.example")
			.split("\n")
			.filter((line) => line.trim() !== "")
		const KEY_LINE = /^(?:# )?([A-Z][A-Z0-9_]*)=$/u
		const keys = lines.flatMap((line) => KEY_LINE.exec(line)?.slice(1, 2) ?? [])
		assert.deepStrictEqual(
			lines.filter((line) => !KEY_LINE.test(line)),
			[],
			"a line that is not a key",
		)
		const code = ["alchemy.run.ts", ...sourceFiles.filter((file) => !file.includes("/test/"))].map(
			read,
		)
		const readme = read("README.md")
		// the assertion above says every line named a key: what is left are names
		const named = keys.filter((key): key is string => key !== undefined)
		for (const key of named) {
			assert.isTrue(
				code.some((text) => text.includes(key)),
				`${key} is read by no source file`,
			)
			assert.isTrue(readme.includes(`\`${key}\``), `${key} is not in the README`)
		}
	})
})
