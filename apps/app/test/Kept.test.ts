import { Effect, Schema } from "effect"
import { assert, describe, it } from "vitest"
import { keptIn } from "../src/Kept.ts"
import type { KeptValue } from "../src/Kept.ts"

// What a browser keeps, read and kept in one place (UIX-5): what it refuses never reaches a page.

const ORDER: KeptValue<"oldest" | "newest", "newest"> = {
	key: "order",
	where: "browser",
	as: Schema.Literals(["oldest", "newest"]),
	otherwise: "newest",
}
const FOLDS: KeptValue<ReadonlyArray<string>, null> = {
	key: "folds",
	where: "tab",
	as: Schema.fromJsonString(Schema.Array(Schema.String)),
	otherwise: null,
}

/** A browser's two storages, as maps of what is in them. */
const browser = (had: ReadonlyArray<readonly [string, string]> = []) => {
	const held = { browser: new Map(had), tab: new Map(had) }
	const kept = keptIn((where) => ({
		getItem: (key) => held[where].get(key) ?? null,
		setItem: (key, value) => void held[where].set(key, value),
	}))
	return { held, kept }
}

describe("what a browser keeps", () => {
	it("is what was kept, in the storage it names, and the start for someone new", () => {
		const { held, kept } = browser()
		assert.strictEqual(Effect.runSync(kept.read(ORDER)), "newest")
		assert.strictEqual(Effect.runSync(kept.read(FOLDS)), null)
		Effect.runSync(kept.keep(ORDER, "oldest"))
		Effect.runSync(kept.keep(FOLDS, ["a"]))
		assert.deepStrictEqual([...held.browser], [["order", "oldest"]])
		assert.deepStrictEqual([...held.tab], [["folds", '["a"]']])
		assert.strictEqual(Effect.runSync(kept.read(ORDER)), "oldest")
		assert.deepStrictEqual(Effect.runSync(kept.read(FOLDS)), ["a"])
	})

	it("starts again where what was kept no longer reads", () => {
		const { kept } = browser([
			["order", "sideways"],
			["folds", "{not json"],
		])
		assert.strictEqual(Effect.runSync(kept.read(ORDER)), "newest")
		assert.strictEqual(Effect.runSync(kept.read(FOLDS)), null)
	})

	it("starts as for someone new, and keeps nothing, in a browser that refuses storage", () => {
		const refuses = keptIn(() => {
			throw new Error("The operation is insecure.")
		})
		assert.strictEqual(Effect.runSync(refuses.read(ORDER)), "newest")
		Effect.runSync(refuses.keep(ORDER, "oldest"))
	})
})
