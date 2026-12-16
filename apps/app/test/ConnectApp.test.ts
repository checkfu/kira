import type { CatalogDetail, CatalogList } from "@kira/board/Catalog"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ConnectApp, CatalogEntryOf, CatalogOf, SIGN_IN_WORDS } from "../src/bots/ConnectApp.ts"
import { BeginSignIn } from "../src/bots/ConnectionSignIn.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Connecting an app from the agent service's list: what each line says of how it signs in, what is
// offered and what is not, and the connection the choice makes. The names are made up: the list is
// the service's, never ours.

const BOT = `agent_${"c".repeat(32)}`

const Stage = Html.component({
	name: "ConnectAppStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => ConnectApp(h, { key: "connect-app" }),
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
		{ id: "odd", name: "Odd App", domain: null, categories: [], how: "other" },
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

const serving = <A, E>(
	base: Layer.Layer<A, E>,
	list: CatalogList,
	asked: Array<{ query: string; page: string | null }> = [],
) =>
	Layer.mergeAll(
		base,
		CatalogOf.toLayer(
			Effect.succeed((args) => {
				asked.push(args)
				return Effect.succeed(list)
			}),
		),
		CatalogEntryOf.toLayer(
			Effect.succeed(({ id }) => {
				const found = DETAILS.find((each) => each.id === id)
				return found === undefined ? Effect.fail("none") : Effect.succeed(found)
			}),
		),
	)

const open = HtmlLocator.role("button", { name: "Connect an app" })

describe("connecting an app from the list", () => {
	it("says how each app signs in before anyone picks it, and offers only what Kira can connect", async () => {
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(open)
			yield* page.expect(HtmlLocator.role("button", { name: "Keyed App, Key" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Open App, No sign-in" })).toExist()
			yield* page.expect(Locator.text("Sign-in", { exact: false })).toExist()
			yield* page.expect(Locator.text("Other setup", { exact: false })).toExist()
			// one that signs in with an account is chosen like the others
			yield* page.expect(HtmlLocator.role("button", { name: "Signing App, Sign-in" })).toExist()
			// the one Kira can't set up says why, and is a line of text, not a button
			yield* page.expect(Locator.text("needs a setup Kira can't do", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Odd App, Other setup" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Keyed App, Key" })).toExist()
			yield* page.expect(Locator.text("asks you first", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
	})

	it("searches by what is typed, and pages through the service's list", async () => {
		const asked: Array<{ query: string; page: string | null }> = []
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(open)
			yield* page.type(HtmlLocator.label("Search apps"), "keyed")
			yield* page.submit(HtmlLocator.role("search", { name: "Find an app" }))
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST, asked)), Effect.runPromise)
		assert.deepStrictEqual(asked, [
			{ query: "", page: null },
			{ query: "keyed", page: null },
		])
	})

	it("says so when the agent service has no list of apps, and points to the address form", async () => {
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(open)
			yield* page
				.expect(Locator.text("The agent service has no list of apps", { exact: false }))
				.toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(serving(layer, { _tag: "Unavailable" })),
			Effect.runPromise,
		)
	})

	it("makes the connection for a key app from its address and settings, and tells where its key goes", async () => {
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(open)
			yield* page.click(HtmlLocator.role("button", { name: "Keyed App, Key" }))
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
			[[BOT, "https://eu-west.keyed.example/mcp", "checking"]],
		)
	})

	it("makes the connection for an app that signs in with an account, then goes on to the app's own page", async () => {
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		const went: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(open)
			yield* page.click(HtmlLocator.role("button", { name: "Signing App, Sign-in" }))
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
		// the connection is made, and the sign-in begun for it: by its id, never its address or a token
		const made = board.connections.list()
		assert.deepStrictEqual(
			made.map((each) => each.server),
			["https://signs.example/mcp"],
		)
		assert.deepStrictEqual(
			went,
			made.map((each) => each.id),
		)
	})

	// a server still on the version before has no sign-in to begin: the connection is made all the same
	it("begins the sign-in again for the connection it made, never making a second", async () => {
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		const went: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(open)
			yield* page.click(HtmlLocator.role("button", { name: "Signing App, Sign-in" }))
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* page.expect(Locator.text("Not yet.")).toExist()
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
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(open)
			yield* page.click(HtmlLocator.role("button", { name: "Signing App, Sign-in" }))
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* page.expect(Locator.text("Connecting…")).toExist()
			// back to the list, and the same app again, while the first is still on its way
			yield* page.click(HtmlLocator.role("button", { name: "Back to the list" }))
			yield* page.click(HtmlLocator.role("button", { name: "Signing App, Sign-in" }))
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
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(open)
			yield* page.click(HtmlLocator.role("button", { name: "Open App, No sign-in" }))
			yield* page.expect(Locator.text("signs in with a key", { exact: false })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
		assert.deepStrictEqual(
			board.connections.list().map((each) => each.server),
			["https://open.example/mcp"],
		)
	})
})
