import type { CatalogDetail, CatalogList } from "@kira/board/Catalog"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ConnectApp, CatalogEntryOf, CatalogOf } from "../src/bots/ConnectApp.ts"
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
		permissions: null,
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
			yield* TestHost.settle
			yield* page.click(open)
			yield* TestHost.settle
			yield* page.expect(HtmlLocator.role("button", { name: "Keyed App, Key" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Open App, No sign-in" })).toExist()
			yield* page.expect(Locator.text("Sign-in", { exact: false })).toExist()
			yield* page.expect(Locator.text("Other setup", { exact: false })).toExist()
			// the ones Kira can't connect say why, and are not chosen by a click
			yield* page
				.expect(
					Locator.text("signs in with an account, which Kira can't start yet", { exact: false }),
				)
				.toExist()
			// one that can't be connected is a line of text, not a button
			yield* page.expect(HtmlLocator.role("button", { name: "Signing App, Sign-in" })).toBeAbsent()
			yield* page.expect(Locator.text("Signing App", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Keyed App, Key" })).toExist()
			yield* page.expect(Locator.text("asks you first", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
	})

	it("searches by what is typed, and pages through the service's list", async () => {
		const asked: Array<{ query: string; page: string | null }> = []
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(open)
			yield* TestHost.settle
			yield* page.type(HtmlLocator.label("Search apps"), "keyed")
			yield* page.submit(HtmlLocator.role("search", { name: "Find an app" }))
			yield* TestHost.settle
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
			yield* TestHost.settle
			yield* page.click(open)
			yield* TestHost.settle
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
			yield* TestHost.settle
			yield* page.click(open)
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Keyed App, Key" }))
			yield* TestHost.settle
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
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
		assert.deepStrictEqual(
			board.connections.list().map((each) => [each.owner, each.server, each.state]),
			[[BOT, "https://eu-west.keyed.example/mcp", "checking"]],
		)
	})

	it("makes the connection for an app with no sign-in, with no key to ask for", async () => {
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(open)
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "Open App, No sign-in" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("signs in with a key", { exact: false })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
		assert.deepStrictEqual(
			board.connections.list().map((each) => each.server),
			["https://open.example/mcp"],
		)
	})
})
