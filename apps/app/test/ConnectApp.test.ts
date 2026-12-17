import type { CatalogDetail, CatalogList } from "@kira/board/Catalog"
import { ToastProvider } from "effect/ui/kit"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CatalogEntryOf, CatalogOf, ConnectForm, SIGN_IN_WORDS } from "../src/bots/ConnectApp.ts"
import { BeginSignIn } from "../src/bots/ConnectionSignIn.ts"
import { only } from "../src/ui/uicontext/components/Emit.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// The form that connects one app of the agent service's catalogue. Connecting asks no bot: what is
// made here is the workspace's. The names are made up: the list is the service's, never ours.

const Stage = Html.component({
	name: "ConnectFormStage",
	model: Schema.Struct({ id: Schema.String }),
	message: StageMessage,
}).make({
	init: () => ({ id: "" }),
	update: ($) => $.model,
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () =>
						ConnectForm(h, {
							key: "form",
							props: { id: model.id, open: true },
							onEmit: only({ Connected: () => StageMessage.Noop() }),
						}),
				}),
		}),
})

const LIST: CatalogList = {
	_tag: "Listed",
	rows: [
		{
			id: "keyed",
			name: "Keyed App",
			domain: "keyed.example",
			categories: ["made-up"],
			how: "key",
		},
		{ id: "open", name: "Open App", domain: null, categories: [], how: "open" },
		{ id: "signs", name: "Signing App", domain: null, categories: [], how: "sign_in" },
	],
	next: null,
}

const DETAILS: ReadonlyArray<CatalogDetail> = [
	{
		id: "keyed",
		name: "Keyed App",
		domain: "keyed.example",
		categories: [],
		how: "key",
		url: "https://{region}.keyed.example/mcp",
		settings: [
			{ id: "region", label: "Region", help: null, placeholder: "eu", default: null, choices: [] },
		],
		header: "X-Keyed",
		permissions: "read only is enough",
	},
	{
		id: "open",
		name: "Open App",
		domain: null,
		categories: [],
		how: "open",
		url: "https://open.example/mcp",
		settings: [],
		header: null,
		permissions: null,
	},
	{
		id: "signs",
		name: "Signing App",
		domain: null,
		categories: [],
		how: "sign_in",
		url: "https://signs.example/mcp",
		settings: [],
		header: null,
		permissions: "read and write your notes",
	},
]

const serving = <A, E>(base: Layer.Layer<A, E>, list: CatalogList) =>
	Layer.mergeAll(
		base,
		CatalogOf.toLayer(Effect.succeed(() => Effect.succeed(list))),
		CatalogEntryOf.toLayer(
			Effect.succeed(({ id }) => {
				const found = DETAILS.find((each) => each.id === id)
				return found === undefined ? Effect.fail("none") : Effect.succeed(found)
			}),
		),
	)

describe("the form that connects an app of the catalogue", () => {
	it("asks no bot, and connects a key app as the workspace's, from its address and settings", async () => {
		const { board, layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { id: "keyed" })
			// no bot is asked: the connection is the workspace's
			yield* page.expect(HtmlLocator.role("combobox", { name: "Bot" })).toBeAbsent()
			yield* page.expect(Locator.text("the X-Keyed header", { exact: false })).toExist()
			yield* page.expect(Locator.text("read only is enough", { exact: false })).toExist()
			// a setting left empty is asked for, and nothing is made
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* page.expect(Locator.text("Region: fill this in to connect.")).toExist()
			assert.deepStrictEqual(board.connections.list(), [])
			// a value that is not a name (it would be a path or another host) is refused
			yield* page.type(HtmlLocator.label("Region"), "evil.example/x")
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* page.expect(Locator.text("Region: letters, digits, dots and dashes only.")).toExist()
			assert.deepStrictEqual(board.connections.list(), [])
			yield* page.type(HtmlLocator.label("Region"), "eu-west")
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
		assert.deepStrictEqual(
			board.connections.list().map((each) => [each.owner, each.server, each.state]),
			[["workspace", "https://eu-west.keyed.example/mcp", "checking"]],
		)
	})

	it("makes the connection for an app that signs in with an account, then goes on to the app's own page", async () => {
		const { board, layer } = world()
		const went: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { id: "signs" })
			// what pressing does is said, with no key to ask for
			yield* page.expect(Locator.text(SIGN_IN_WORDS)).toExist()
			yield* page.expect(Locator.text("signs in with a key", { exact: false })).toBeAbsent()
			// what it asks for is the sign-in's, not a key's
			yield* page
				.expect(
					Locator.text("signing in gives access to: read and write your notes", { exact: false }),
				)
				.toExist()
			yield* page.expect(Locator.text("its key needs", { exact: false })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
		}).pipe(
			Effect.scoped,
			Effect.provide([
				serving(layer, LIST),
				BeginSignIn.toLayer(
					Effect.succeed(({ id }) =>
						Effect.sync(() => {
							went.push(id)
							return { error: null }
						}),
					),
				),
			]),
			Effect.runPromise,
		)
		// the connection is made for the workspace, and the sign-in begun for it: by its id
		const made = board.connections.list()
		assert.deepStrictEqual(
			made.map((each) => [each.owner, each.server]),
			[["workspace", "https://signs.example/mcp"]],
		)
		assert.deepStrictEqual(
			went,
			made.map((each) => each.id),
		)
	})

	// a server still on the version before has no sign-in to begin: the connection is made all the same
	it("begins the sign-in again for the connection it made, never making a second", async () => {
		const { board, layer } = world()
		const went: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { id: "signs" })
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* page.expect(Locator.text("Not yet.")).toExist()
			// the form stayed, and the same press begins it again
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
		}).pipe(
			Effect.scoped,
			Effect.provide([
				serving(layer, LIST),
				BeginSignIn.toLayer(
					Effect.succeed(({ id }) =>
						Effect.sync(() => {
							went.push(id)
							return { error: went.length === 1 ? "Not yet." : null }
						}),
					),
				),
			]),
			Effect.runPromise,
		)
		const made = board.connections.list().map((each) => each.id)
		assert.strictEqual(made.length, 1)
		assert.deepStrictEqual(went, [...made, ...made])
	})

	it("is not asked to make a second connection while the sign-in of the first is being begun", async () => {
		const { board, layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { id: "signs" })
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* page.expect(Locator.text("Connecting…")).toExist()
			// pressed again while it is on its way: the same one, never a second
			yield* page.click(HtmlLocator.role("button", { name: "Connecting…" }))
		}).pipe(
			Effect.scoped,
			Effect.provide([
				serving(layer, LIST),
				BeginSignIn.toLayer(Effect.succeed(() => Effect.never)),
			]),
			Effect.runPromise,
		)
		assert.strictEqual(board.connections.list().length, 1)
	})

	it("makes the connection for an app with no sign-in, with no key to ask for", async () => {
		const { board, layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { id: "open" })
			yield* page.expect(Locator.text("signs in with a key", { exact: false })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
		assert.deepStrictEqual(
			board.connections.list().map((each) => [each.owner, each.server]),
			[["workspace", "https://open.example/mcp"]],
		)
	})
})
