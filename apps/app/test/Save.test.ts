import { assert, describe, it } from "vitest"
import { Schema } from "effect"
import {
	cleared,
	failed,
	IDLE,
	isSaving,
	restored,
	Save,
	SAVING,
	SaveField,
	settled,
	whyOf,
} from "../src/Save.ts"

const all = [IDLE, SAVING, failed("no")] as const

describe("a change being sent", () => {
	it("is on its way only while it is saving, and has a reason only when it failed", () => {
		assert.deepStrictEqual(
			all.map((save) => [isSaving(save), whyOf(save)]),
			[
				[false, null],
				[true, null],
				[false, "no"],
			],
		)
	})

	it("is taken when its answer has no error, and refused with it otherwise", () => {
		assert.deepStrictEqual(settled(null), IDLE)
		assert.deepStrictEqual(settled("The host said no."), failed("The host said no."))
	})

	it("lets go of a refusal when typing goes on, and leaves one on its way on its way", () => {
		assert.deepStrictEqual(all.map(cleared), [IDLE, SAVING, IDLE])
	})

	it("is never on its way after Back or a reload, and keeps a refusal", () => {
		assert.deepStrictEqual(all.map(restored), [IDLE, IDLE, failed("no")])
	})

	it("reads as not sent in a model kept before there was one", () => {
		const Model = Schema.Struct({ save: SaveField })
		assert.deepStrictEqual(Schema.decodeUnknownSync(Model)({}), { save: IDLE })
		assert.deepStrictEqual(Schema.decodeUnknownSync(Model)({ save: SAVING }), { save: SAVING })
		assert.deepStrictEqual(Schema.decodeUnknownSync(Save)(failed("x")), failed("x"))
	})
})
