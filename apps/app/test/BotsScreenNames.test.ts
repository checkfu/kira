import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// Every screen component's name is its address in an error: two components under one name make a
// trace that points at both, and a test that mounts one while meaning the other.

const FILES = ["../src/bots/Connections.ts", "../src/bots/BotConnections.ts"]

describe("the Bots screens' names", () => {
	it("are not shared by two components", () => {
		const named: Record<string, string> = {}
		const shared: Array<string> = []
		for (const file of FILES) {
			const source = readFileSync(new URL(file, import.meta.url), "utf8")
			for (const each of source.matchAll(/name: "(\w+)",/g)) {
				const name = each[1]
				if (name === undefined) {
					continue
				}
				if (named[name] !== undefined && named[name] !== file) {
					shared.push(name)
				}
				named[name] = file
			}
		}
		assert.deepStrictEqual(shared, [])
	})
})
