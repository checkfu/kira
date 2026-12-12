import { Effect, Exit } from "effect"
import { assert, describe, it } from "vitest"
import { asking, isRefused, refusal } from "../src/Refused.ts"

describe("asking the board", () => {
	it("answers, fails with the refusal thrown, and leaves any other throw a defect", () => {
		assert.strictEqual(Effect.runSync(asking(() => 7)), 7)

		const refused = Effect.runSyncExit(
			asking(() => {
				throw refusal("NotFound")
			}),
		)
		assert.isTrue(Exit.isFailure(refused))
		const failure = Effect.runSync(
			Effect.flip(
				asking(() => {
					throw refusal("NotFound")
				}),
			),
		)
		assert.isTrue(isRefused(failure))
		assert.strictEqual(failure.tag, "NotFound")

		const broken = Effect.runSyncExit(
			Effect.flip(
				asking(() => {
					throw new TypeError("a fault of ours")
				}),
			),
		)
		// not a refusal: it is not turned into an answer
		assert.isTrue(Exit.isFailure(broken))
	})
})
