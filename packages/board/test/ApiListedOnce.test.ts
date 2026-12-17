import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// Each Api*.ts file names the calls of its group twice: once at the `class` that declares them,
// once as a line in the group's list. A name listed twice in one group is a bad merge that
// silently shadows the first entry — the client calls one and the server answers the other.

const FILES = [
	"../src/ApiPeople.ts",
	"../src/ApiAutomation.ts",
	"../src/ApiPages.ts",
	"../src/ApiTalk.ts",
	"../src/ApiWork.ts",
]

describe("the API groups' lists", () => {
	it("name each call once", () => {
		const duplicates: Record<string, ReadonlyArray<string>> = {}
		for (const file of FILES) {
			const source = readFileSync(new URL(file, import.meta.url), "utf8")
			const names = [...source.matchAll(/^\t([A-Z]\w*),$/gmu)].map((each) => each[1] ?? "")
			const repeated = names.filter((name, at) => names.indexOf(name) !== at)
			if (repeated.length > 0) {
				duplicates[file] = [...new Set(repeated)]
			}
		}
		assert.deepStrictEqual(duplicates, {})
	})
})
