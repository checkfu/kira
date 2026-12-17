import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// Every screen component's name is its address in an error: two components under one name make a
// trace that points at both, and a test that mounts one while meaning the other.

const FILES = ["../src/bots/Connections.ts", "../src/bots/BotConnections.ts"]

describe("the Bots screens' names", () => {
	it("are not shared by two components", () => {
		const named = new Map<string, string>()
		const shared: Array<string> = []
		for (const file of FILES) {
			const source = readFileSync(new URL(file, import.meta.url), "utf8")
			for (const [, name] of source.matchAll(/name: "(\w+)",/g)) {
				if (name === undefined) {
					continue
				}
				const seen = named.get(name)
				if (seen !== undefined && seen !== file) {
					shared.push(name)
				}
				named.set(name, file)
			}
		}
		assert.deepStrictEqual(shared, [])
	})
})
