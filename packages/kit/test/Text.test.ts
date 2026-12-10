import * as Domain from "@alchemy.run/domain"
import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { digestOf, TextStoreInMemory, TextVault } from "../src/Text.ts"

const Body = Domain.Sealed(Schema.String)

it.effect("an event holds the text's digest, and erasing a record's text erases it", () =>
	Effect.gen(function* () {
		const vault = yield* Domain.Vault
		const sealed = yield* vault.seal(Body, "issue_1", "Add search")
		assert.deepStrictEqual(sealed, {
			subject: "issue_1",
			box: `text.${yield* digestOf(JSON.stringify("Add search"))}`,
		})
		assert.deepStrictEqual(yield* vault.seal(Body, "issue_1", "Add search"), sealed)
		assert.deepStrictEqual(yield* vault.open(Body, sealed), Option.some("Add search"))
		yield* vault.shred("issue_1")
		assert.deepStrictEqual(yield* vault.open(Body, sealed), Option.none())
	}).pipe(Effect.provide(TextVault.pipe(Layer.provide(TextStoreInMemory)))),
)
