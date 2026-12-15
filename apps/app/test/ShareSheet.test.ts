import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { linkOf, ShareOf, ShareSheet, TurnShareOff, TurnShareOn } from "../src/design/ShareSheet.ts"
import { GetDoor } from "../src/settings/Door.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// A design's link anyone may open to look: off until it is turned on, shown once as it is made,
// and off at once when it is turned off.

const SECRET = "ab".repeat(32)
const DOOR = "https://door.example"

const Stage = Html.component({
	name: "ShareStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => ShareSheet(h, { key: "share", props: { id: "doc_1", open: true } }),
		}),
})

const serving = <A, E>(base: Layer.Layer<A, E>, on: { value: boolean }, did: Array<string>) =>
	Layer.mergeAll(
		base,
		GetDoor.toLayer(Effect.succeed(() => Effect.succeed({ url: DOOR }))),
		ShareOf.toLayer(
			Effect.succeed(() =>
				Effect.succeed({ on: on.value, by: on.value ? "Ada" : null, at: on.value ? 1 : null }),
			),
		),
		TurnShareOn.toLayer(
			Effect.succeed(() =>
				Effect.sync(() => {
					did.push("on")
					on.value = true
					return SECRET
				}),
			),
		),
		TurnShareOff.toLayer(
			Effect.succeed(() =>
				Effect.sync(() => {
					did.push("off")
					on.value = false
				}),
			),
		),
	)

describe("a design's link", () => {
	it("is off until it is turned on, and says what a link shows before anyone turns it on", async () => {
		const { layer } = world()
		const did: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("with no sign-in", { exact: false })).toExist()
			yield* page
				.expect(Locator.text("cannot change it, comment on it", { exact: false }))
				.toExist()
			yield* page
				.expect(HtmlLocator.role("switch", { name: "Anyone with the link can look" }))
				.toExist()
			// no link is shown, and nothing was made
			yield* page.expect(HtmlLocator.label("The link")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(serving(layer, { value: false }, did)), Effect.runPromise)
		assert.deepStrictEqual(did, [])
	})

	it("shows the link once as it is made, at the door's address, and says so", async () => {
		const { layer } = world()
		const did: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("switch", { name: "Anyone with the link can look" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("The link")).toHaveValue(`${DOOR}/share/${SECRET}`)
			yield* page
				.expect(Locator.text("This is the only time the link is shown", { exact: false }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(layer, { value: false }, did)), Effect.runPromise)
		assert.deepStrictEqual(did, ["on"])
	})

	it("turns off at once, and a link that is on but was not made here is not shown again", async () => {
		const { layer } = world()
		const did: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			// on from before: no secret to show, only a way to make a new one
			yield* page.expect(Locator.text("It can't be shown again", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.label("The link")).toBeAbsent()
			yield* page.click(HtmlLocator.role("switch", { name: "Anyone with the link can look" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(serving(layer, { value: true }, did)), Effect.runPromise)
		assert.deepStrictEqual(did, ["off"])
	})

	it("makes a new link on request, which ends the old", async () => {
		const { layer } = world()
		const did: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Make a new link" }))
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.label("The link")).toHaveValue(`${DOOR}/share/${SECRET}`)
		}).pipe(Effect.scoped, Effect.provide(serving(layer, { value: true }, did)), Effect.runPromise)
		assert.deepStrictEqual(did, ["on"])
	})

	it("is made at the door's address, and has none where the stage has no door", () => {
		assert.strictEqual(
			linkOf("https://door.example/", SECRET),
			`https://door.example/share/${SECRET}`,
		)
		assert.isNull(linkOf(null, SECRET))
	})
})
