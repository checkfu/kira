import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import {
	BeginSignIn,
	ConnectionSignIn,
	SIGN_IN_ABOUT,
	SignInOf,
	SignInStand,
} from "../src/bots/ConnectionSignIn.ts"
import { StageMessage, world } from "./world.ts"

// Signing in to an app with an account, on a connection's card: what it says of how the last try went, in
// words; and a button that goes to the app's own page, by the connection's id and nothing else.

const Stage = Html.component({
	name: "SignInStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => ConnectionSignIn(h, { key: "signin", props: { id: "c1" } }),
})

const BrokenStage = Html.component({
	name: "BrokenSignInStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => ConnectionSignIn(h, { key: "signin", props: { id: "c1", broken: true } }),
})

const stands = {
	none: { standing: "none", words: "" },
	refused: {
		standing: "refused",
		words: "You didn't allow it at the app's page. Nothing was connected.",
	},
	abandoned: {
		standing: "abandoned",
		words: "The sign-in wasn't finished, so nothing was connected. Try again when you are ready.",
	},
	connected: { standing: "connected", words: "Signed in: the app is connected." },
} satisfies Readonly<Record<string, SignInStand>>

const server = (stand: SignInStand, error: string | null = null) => {
	const went: Array<string> = []
	const layer = Layer.mergeAll(
		SignInOf.toLayer(Effect.succeed(() => Effect.succeed(stand))),
		BeginSignIn.toLayer(
			Effect.succeed(({ id }) =>
				Effect.sync(() => {
					went.push(id)
					return { error }
				}),
			),
		),
	)
	return { layer, went }
}

const button = (name: string) => HtmlLocator.role("button", { name })

describe("a connection's account sign-in", () => {
	it("says what pressing does before any try, and goes to the app by the connection's id", async () => {
		const { layer, went } = server(stands.none)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text(SIGN_IN_ABOUT)).toExist()
			yield* page.click(button("Sign in with an account"))
			yield* TestHost.settle
			assert.deepStrictEqual(went, ["c1"])
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("is offered again when the person comes back from the app's page by the browser's cache", async () => {
		const { layer, went } = server(stands.none)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(button("Sign in with an account"))
			yield* TestHost.settle
			// gone to the app's page: nothing more is sent from here
			yield* page.expect(button("Going to the app…")).toExist()
			yield* TestHost.setVisible(false)
			yield* TestHost.setVisible(true)
			yield* TestHost.settle
			// back by Back, with the page as it was left: another try is possible
			yield* page.expect(button("Sign in with an account")).toExist()
			yield* page.click(button("Sign in with an account"))
			yield* TestHost.settle
			assert.deepStrictEqual(went, ["c1", "c1"])
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})

	it("says in words when a try was refused, never finished, or went through, and offers another try", async () => {
		for (const [stand, again] of [
			[stands.refused, true],
			[stands.abandoned, true],
			[stands.connected, true],
		] as const) {
			const { layer } = server(stand)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				yield* TestHost.settle
				yield* page.expect(Locator.text(stand.words)).toExist()
				yield* page.expect(button(again ? "Sign in again" : "Sign in with an account")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.provideMerge(layer, world().layer)),
				Effect.runPromise,
			)
		}
	})

	it("says why a sign-in could not be started, and stays where it is", async () => {
		const { layer } = server(
			stands.none,
			"This app doesn't let kira start an account sign-in for it. Use its key, or ask whoever runs it.",
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(button("Sign in with an account"))
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("doesn't let kira start an account sign-in", { exact: false }))
				.toExist()
			yield* page.expect(button("Sign in with an account")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(layer, world().layer)),
			Effect.runPromise,
		)
	})
})

describe("what an older page reads", () => {
	it("takes a standing it does not know as not finished, never an error", () => {
		const read = Schema.decodeUnknownSync(SignInStand)({
			standing: "paused-by-the-future",
			words: "x",
		})
		assert.strictEqual(read.standing, "abandoned")
	})

	it("offers no account on a server that broke with none ever tried, and still offers it again after one lapsed", async () => {
		const none = server(stands.none)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BrokenStage, {})
			yield* TestHost.settle
			yield* page.expect(button("Sign in with an account")).toBeAbsent()
			yield* page.expect(Locator.text(SIGN_IN_ABOUT)).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(none.layer, world().layer)),
			Effect.runPromise,
		)
		const lapsed = server(stands.connected)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BrokenStage, {})
			yield* TestHost.settle
			yield* page.expect(button("Sign in again")).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.provideMerge(lapsed.layer, world().layer)),
			Effect.runPromise,
		)
	})
})
