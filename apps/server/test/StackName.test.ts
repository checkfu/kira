import { readFileSync } from "node:fs"
import { assert, describe, it } from "vitest"

// The stack's name is part of every deployed resource's identity: Alchemy keeps a deployment's state
// under it, so a deploy under another name creates a second, empty deployment beside the first and
// leaves the first at the release it was on. That happened on 2026-12-17 when the name was respelled
// by a sweep (releases 47 to 50 went to workers nobody used); the production deployment was then
// moved to the lower-case spelling by copying its state records, and this holds it there.

describe("the deploy stack's name", () => {
	it("is kira, as the deployments that exist were made", () => {
		const source = readFileSync(new URL("../../../alchemy.run.ts", import.meta.url), "utf8")
		assert.match(source, /export default Alchemy\.Stack\(\n\t"kira",\n/u)
	})
})

describe("the bucket every file and backup is copied to", () => {
	it("is kept by a deploy of a release from before it", () => {
		const source = readFileSync(new URL("../src/Workspace.ts", import.meta.url), "utf8")
		assert.match(source, /R2\.Bucket\("Copies"\)\.pipe\(Alchemy\.RemovalPolicy\.retain\(\)\)/u)
	})
})
