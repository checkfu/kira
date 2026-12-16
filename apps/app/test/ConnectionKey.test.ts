import { CodeHostFailed } from "@kira/wire/CodeApi"
import { Effect, Layer, Redacted, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	ConnectionKey,
	ConnectionKeyOf,
	KeepConnectionKey,
	keyWords,
	RemoveConnectionKey,
	WRONG_VALUE,
} from "../src/bots/ConnectionKey.ts"
import type { KeyState } from "../src/bots/ConnectionKey.ts"
import { StageMessage, world } from "./world.ts"

// A connection's key: said as set (for which address, by whom, when) or not; given in a field that
// keeps nothing, sent by the connection's id and never an address; replaced and removed.

const ADDRESS = "https://mcp.example.com/v1"
const TOKEN = "tok-4d7a1c-never-shown"
const none: KeyState = { address: ADDRESS, set: false, by: null, at: null }
const set: KeyState = { address: ADDRESS, set: true, by: "Ada", at: "2026-12-15T10:00:00.000Z" }
const button = (name: string) => HtmlLocator.role("button", { name })

const Stage = Html.component({
	name: "KeyStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => ConnectionKey(h, { key: "key", props: { id: "c1" } }),
})

/** What the server says of the key, what it was sent, and what it answers a send with. */
const server = (answers: { state: KeyState; error?: string | null }) => {
	const kept: Array<{ readonly value: string; readonly header: string | undefined }> = []
	const removed: Array<string> = []
	const layer = Layer.mergeAll(
		ConnectionKeyOf.toLayer(Effect.succeed(() => Effect.succeed(answers.state))),
		KeepConnectionKey.toLayer(
			Effect.succeed(({ value, header }) =>
				Effect.sync(() => {
					kept.push({ value: Redacted.value(value), header })
					if ((answers.error ?? null) === null) {
						answers.state = set
					}
					return { error: answers.error ?? null }
				}),
			),
		),
		RemoveConnectionKey.toLayer(
			Effect.succeed(({ id }) =>
				Effect.sync(() => {
					removed.push(id)
					answers.state = none
					return { error: null }
				}),
			),
		),
	)
	return { layer, kept, removed }
}

describe("a connection's key", () => {
	it("is said as not set, or as set for its address by whom and when, never what it is", () => {
		assert.include(keyWords(none), `No key is set for ${ADDRESS}`)
		assert.include(keyWords(set), `A key is set for ${ADDRESS} by Ada on `)
		assert.include(keyWords(set), "never shown again")
	})

	it("is given in a field, sent by the connection's id alone, and is then said to be set", async () => {
		const { layer, kept } = server({ state: none })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(button("Remove its key")).toBeAbsent()
			yield* page.click(button("Add its key"))
			yield* page.type(HtmlLocator.label("Key"), TOKEN)
			yield* page.submit(HtmlLocator.label("Key"))
			assert.deepStrictEqual(kept, [{ value: TOKEN, header: undefined }])
			yield* page.expect(Locator.text(TOKEN)).toBeAbsent()
			yield* page.expect(button("Remove its key")).toExist()
			yield* page.expect(HtmlLocator.label("Key")).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("sends a header of its own beside the value, refuses a value too short without sending, and says why a send failed", async () => {
		const { layer, kept } = server({
			state: none,
			error: "The agent service wouldn't keep it (400).",
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(button("Add its key"))
			yield* page.type(HtmlLocator.label("Key"), "short")
			yield* page.submit(HtmlLocator.label("Key"))
			assert.deepStrictEqual(kept, [])
			yield* page.expect(Locator.text(WRONG_VALUE)).toExist()
			yield* page.type(HtmlLocator.label("Key"), TOKEN)
			yield* page.type(HtmlLocator.label("Header"), "X-Api-Key")
			yield* page.submit(HtmlLocator.label("Key"))
			assert.deepStrictEqual(kept, [{ value: TOKEN, header: "X-Api-Key" }])
			// refused: the form stays as it was, with why
			yield* page.expect(Locator.text("The agent service wouldn't keep it (400).")).toExist()
			yield* page.expect(HtmlLocator.label("Key")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("is replaced and removed from a set key's card", async () => {
		const { layer, removed } = server({ state: set })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(button("Replace its key")).toExist()
			yield* page.click(button("Remove its key"))
			assert.deepStrictEqual(removed, ["c1"])
			yield* page.expect(button("Add its key")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})
})

describe("a connection's key the agent service refused to read", () => {
	it("says the agent service refused, with its reason, where the card would be", async () => {
		const layer = Layer.provideMerge(
			ConnectionKeyOf.toLayer(
				Effect.succeed(() =>
					Effect.fail(
						new CodeHostFailed({
							error: "The agent service refused it (404). It said: The vault was not found.",
						}),
					),
				),
			),
			world().layer,
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("The agent service refused it (404)", { exact: false }))
				.toExist()
			yield* page.expect(Locator.text("The vault was not found", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
