import * as Domain from "@alchemy.run/domain"
import { assert, it } from "@effect/vitest"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import {
	digestOf,
	openText,
	openTexts,
	shredRecord,
	textKey,
	TextStoreInMemory,
	TextVault,
} from "../src/Text.ts"

const Body = Domain.Sealed(Schema.String)

it.effect("an event holds the text's digest, and erasing a record's text erases it", () =>
	Effect.gen(function* () {
		const vault = yield* Domain.Vault
		const sealed = yield* vault.seal(Body, "task_1", "Add search")
		assert.deepStrictEqual(sealed, {
			subject: "task_1",
			box: `text.${yield* digestOf(JSON.stringify("Add search"))}`,
		})
		assert.deepStrictEqual(yield* vault.seal(Body, "task_1", "Add search"), sealed)
		assert.deepStrictEqual(yield* vault.open(Body, sealed), Option.some("Add search"))
		yield* vault.shred("task_1")
		assert.deepStrictEqual(yield* vault.open(Body, sealed), Option.none())
	}).pipe(Effect.provide(TextVault.pipe(Layer.provide(TextStoreInMemory)))),
)

const Renamed = Schema.Struct({ id: Schema.String, title: Body })

it.effect("shredding one record erases its texts only, and its events still decode", () =>
	Effect.gen(function* () {
		const vault = yield* Domain.Vault
		const first = yield* vault.seal(Body, "task_1", "Add search")
		const second = yield* vault.seal(Body, "task_2", "Add search")
		const stored = yield* Schema.encodeEffect(Renamed)({ id: "task_1", title: first })
		yield* shredRecord("task_1")
		assert.deepStrictEqual(yield* openText(first), Option.none())
		assert.deepStrictEqual(yield* openText(second), Option.some("Add search"))
		assert.deepStrictEqual(yield* vault.open(Body, second), Option.some("Add search"))
		assert.deepStrictEqual(yield* Schema.decodeEffect(Renamed)(stored), {
			id: "task_1",
			title: first,
		})
	}).pipe(Effect.provide(TextVault.pipe(Layer.provideMerge(TextStoreInMemory)))),
)

it.effect("opens many texts together, and leaves out what is not a stored text", () =>
	Effect.gen(function* () {
		const vault = yield* Domain.Vault
		const title = yield* vault.seal(Body, "task_1", "Add search")
		const other = { subject: "task_2", box: "v1.sealed" }
		const opened = yield* openTexts([title, other, { subject: "task_3", box: title.box }])
		assert.deepStrictEqual([...opened], [[textKey(title), "Add search"]])
	}).pipe(Effect.provide(TextVault.pipe(Layer.provideMerge(TextStoreInMemory)))),
)
