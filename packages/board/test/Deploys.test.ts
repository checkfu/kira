import { assert, describe, it } from "vitest"
import { makeBoard } from "../src/Board.ts"
import { deployIdOf, QUIET_BEFORE_BACK, SEEN_EVERY, shaIn } from "../src/Deploys.ts"
import type { VersionSeen } from "../src/Deploys.ts"
import { isRefused } from "../src/Refused.ts"
import { memory } from "./sqlite.ts"

// Deploys, as Kira sees them in its collector's traces: each Worker version that served a call,
// numbered per Worker, written only when something moved.

const T0 = 1_800_000_000_000

const board = () => {
	const sql = memory()
	return { ...makeBoard(sql), sql }
}

const version = (more: Partial<VersionSeen> = {}): VersionSeen => ({
	worker: "api",
	version: "v1",
	tag: "",
	message: "",
	at: T0,
	...more,
})

const tagOf = (work: () => void): string => {
	try {
		work()
		return "ran"
	} catch (error) {
		return isRefused(error) ? error.tag : String(error)
	}
}

describe("deploys", () => {
	it("are each version a Worker served, numbered per Worker in the order first seen", () => {
		const { deploys, history } = board()
		deploys.seen([
			version(),
			version({ worker: "web", version: "w1", at: T0 + 1 }),
			version({ version: "v2", message: "Deploy 3f9a2c1d from main", at: T0 + 2 }),
		])
		assert.deepStrictEqual(
			deploys.list("api").map((each) => [each.version, each.number, each.current, each.sha]),
			[
				["v2", 2, true, "3f9a2c1d"],
				["v1", 1, false, null],
			],
		)
		assert.strictEqual(deploys.ofVersion("web", "w1")?.number, 1)
		const [line] = history("deploy", deployIdOf("api", "v2"))
		assert.strictEqual(line?.by, "deploys")
		assert.strictEqual(line?.field, "created")
	})

	it("write a sighting at most once in ten minutes, and nothing when nothing moved", () => {
		const { deploys, history } = board()
		deploys.seen([version()])
		deploys.seen([version({ at: T0 + SEEN_EVERY - 1 })])
		assert.strictEqual(deploys.ofVersion("api", "v1")?.lastSeen, T0)
		deploys.seen([version({ at: T0 + SEEN_EVERY })])
		assert.strictEqual(deploys.ofVersion("api", "v1")?.lastSeen, T0 + SEEN_EVERY)
		// a sighting is no line of history
		assert.strictEqual(history("deploy", deployIdOf("api", "v1")).length, 1)
	})

	it("call an older version serving again a rollback only once the current one has gone quiet", () => {
		const { deploys } = board()
		deploys.seen([version(), version({ version: "v2", at: T0 + 1 })])
		// a rollout: both serve, the newer stays current
		deploys.seen([version({ at: T0 + SEEN_EVERY + 5 })])
		assert.isTrue(deploys.ofVersion("api", "v2")?.current)
		// v2 unseen since, and v1 serving: it is current again
		deploys.seen([version({ at: T0 + 1 + QUIET_BEFORE_BACK + SEEN_EVERY })])
		assert.isTrue(deploys.ofVersion("api", "v1")?.current)
		assert.isFalse(deploys.ofVersion("api", "v2")?.current)
		assert.strictEqual(deploys.list("api").length, 2)
	})

	it("take a hand-over whole, each as the collector sends it", () => {
		const { deploys } = board()
		assert.strictEqual(
			tagOf(() => deploys.seen([version(), version({ tag: "x".repeat(301) })])),
			"BadInput",
		)
		assert.deepStrictEqual(deploys.list(), [])
	})

	it("find a commit in a tag or a message, and nothing in words", () => {
		assert.strictEqual(shaIn("", "release 9f8e7d6c5b4a"), "9f8e7d6c5b4a")
		assert.strictEqual(
			shaIn("v1.2.3", "fix the deadbeefcafe00000000000000000000000000001 crash"),
			null,
		)
		assert.strictEqual(shaIn("ABCDEF1"), "abcdef1")
		assert.strictEqual(shaIn("decade", "faced"), null)
	})
})
