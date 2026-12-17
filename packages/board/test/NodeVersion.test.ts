import { readFileSync } from "node:fs"
import { Schema } from "effect"
import { assert, describe, it } from "vitest"
import { nodeRefusal, wantedNode } from "./nodeVersion.ts"

const Package = Schema.fromJsonString(
	Schema.Struct({ engines: Schema.Struct({ node: Schema.String }) }),
)

describe("the Node the tests run on", () => {
	it("is refused in a line when it is older than the one asked for", () => {
		for (const older of ["22.20.0", "24.9.9", "24.22.2"]) {
			assert.strictEqual(
				nodeRefusal(older, "24.22.3\n"),
				`kira's tests need Node 24.22.3 or newer (.node-version): this is Node ${older}.`,
			)
		}
		for (const taken of ["24.22.3", "24.23.0", "25.0.0"]) {
			assert.isUndefined(nodeRefusal(taken, "24.22.3\n"))
		}
	})

	it("is the same in package.json as in .node-version", () => {
		const { engines } = Schema.decodeSync(Package)(
			readFileSync(new URL("../../../package.json", import.meta.url), "utf8"),
		)
		assert.strictEqual(engines.node, `>=${wantedNode.trim()}`)
	})
})
