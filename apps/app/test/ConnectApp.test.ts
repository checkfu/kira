import { NO_HOST } from "@kira/board/CodeSessions"
import type { CatalogDetail, CatalogList } from "@kira/board/Catalog"
import { person } from "@kira/board/Values"
import { ToastProvider } from "effect/ui/kit"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CatalogEntryOf, CatalogOf, SIGN_IN_WORDS } from "../src/bots/ConnectApp.ts"
import { BeginSignIn } from "../src/bots/ConnectionSignIn.ts"
import { Connections } from "../src/bots/Connections.ts"
import { ModelKeysOf } from "../src/ModelKeys.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The connections page: the wall of apps the agent service knows, the tile for a server by its
// address, and what connecting one needs. The names are made up: the list is the service's, never
// ours.

const BOT = `agent_${"c".repeat(32)}`

const Stage = Html.component({
	name: "ConnectWallStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () => Connections(h, { key: "connections" }),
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
			categories: ["crm"],
			how: "key",
		},
		{ id: "open", name: "Open App", domain: null, categories: [], how: "open" },
		{ id: "signs", name: "Signing App", domain: null, categories: [], how: "sign_in" },
		{ id: "odd", name: "Odd App", domain: null, categories: [], how: "other" },
	],
	next: null,
	popular: [],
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
	list:
		| CatalogList
		| ((args: { query: string; page: string | null; kind?: string | undefined }) => CatalogList),
	asked: Array<{ query: string; page: string | null; kind?: string | undefined }> = [],
) =>
	Layer.mergeAll(
		base,
		CatalogOf.toLayer(
			Effect.succeed((args) => {
				asked.push(args)
				return Effect.succeed(typeof list === "function" ? list(args) : list)
			}),
		),
		CatalogEntryOf.toLayer(
			Effect.succeed(({ id }) => {
				const found = DETAILS.find((each) => each.id === id)
				return found === undefined ? Effect.fail("none") : Effect.succeed(found)
			}),
		),
	)

const wallStage = HtmlLocator.role("list", { name: "Apps" })

describe("the wall of apps on the connections page", () => {
	it("renders the catalogue's rows as tiles, saying how each signs in, and offers only what kira can connect", async () => {
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("button", { name: "Keyed App, Key" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Open App, No sign-in" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Signing App, Sign-in" })).toExist()
			// the one kira can't set up says why, and is a line of text, not a button
			yield* page.expect(Locator.text("needs a setup kira can't do", { exact: false })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Odd App, Other setup" })).toBeAbsent()
			// the server by its address stands first, whatever the list holds
			yield* page
				.expect(HtmlLocator.role("button", { name: "Add a server by its address" }))
				.toExist()
			// its kinds are chips over the wall
			yield* page.expect(HtmlLocator.role("button", { name: "CRM" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
	})

	it("narrows the wall by a kind's chip, and by what is typed, asking the service for each search", async () => {
		const asked: Array<{ query: string; page: string | null; kind?: string | undefined }> = []
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			// the chip lit says so to a reader that cannot see its colour
			yield* page
				.expect(HtmlLocator.role("button", { name: "All" }))
				.toHaveAttribute("aria-pressed", "true")
			yield* page.click(HtmlLocator.role("button", { name: "CRM" }))
			yield* page
				.expect(HtmlLocator.role("button", { name: "CRM" }))
				.toHaveAttribute("aria-pressed", "true")
			yield* page.expect(HtmlLocator.role("button", { name: "Open App, No sign-in" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Keyed App, Key" })).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "All" }))
			yield* page.type(HtmlLocator.label("Search apps"), "keyed")
			yield* page.submit(HtmlLocator.role("search", { name: "Find an app" }))
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST, asked)), Effect.runPromise)
		// a kind is asked of the server, which lists every app of it
		assert.deepStrictEqual(asked, [
			{ query: "", page: null, kind: "" },
			{ query: "", page: null, kind: "crm" },
			// "All" is the list already read, which is not asked for again within the minute
			{ query: "keyed", page: null, kind: "" },
		])
	})

	// KIR-844: a kind lists every app of it, not those of the page shown
	it("lists every app of a kind the server names, though none of it was on the page shown", async () => {
		const asked: Array<{ query: string; page: string | null; kind?: string | undefined }> = []
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		const payments: CatalogList = {
			_tag: "Listed",
			rows: [
				{ id: "pay1", name: "First Pay", domain: null, categories: ["payments"], how: "key" },
				{ id: "pay2", name: "Second Pay", domain: null, categories: ["payments"], how: "open" },
			],
			next: null,
			popular: [],
		}
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			// no app of the page shown is a payment app, and the kind is offered all the same
			yield* page.expect(HtmlLocator.role("button", { name: "Payments" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "First Pay, Key" })).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Payments" }))
			yield* page.expect(HtmlLocator.role("button", { name: "First Pay, Key" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Second Pay, No sign-in" })).toExist()
			// the other kinds stay to choose from, and the apps of the page shown are gone
			yield* page.expect(HtmlLocator.role("button", { name: "CRM" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Open App, No sign-in" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(serving(layer, (args) => (args.kind === "payments" ? payments : LIST), asked)),
			Effect.runPromise,
		)
		assert.deepStrictEqual(
			asked.map((each) => each.kind),
			["", "payments"],
		)
	})

	it("leads the plain list with the popular apps, then the rest, each tile one line with the same size", async () => {
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		const first = LIST._tag === "Listed" ? LIST.rows[2] : undefined
		assert.isDefined(first)
		const led: CatalogList =
			LIST._tag === "Listed" && first !== undefined
				? { ...LIST, rows: LIST.rows.filter((row) => row.id !== first.id), popular: [first] }
				: LIST
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Popular", { exact: true })).toExist()
			yield* page.expect(Locator.text("All apps", { exact: true })).toExist()
			yield* page.expect(HtmlLocator.role("list", { name: "Popular apps" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Signing App, Sign-in" })).toExist()
			// a search lists what it finds, with no heading ahead of it
			yield* page.type(HtmlLocator.label("Search apps"), "keyed")
			yield* page.submit(HtmlLocator.role("search", { name: "Find an app" }))
			yield* page.expect(Locator.text("Popular", { exact: true })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(serving(layer, led)), Effect.runPromise)
	})

	it("says so when the agent service has no list of apps, and the wall holds no tile but the link to a server by its address", async () => {
		const { layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page
				.expect(Locator.text("The agent service has no list of apps", { exact: false }))
				.toExist()
			yield* page.expect(Locator.inside(wallStage, HtmlLocator.role("listitem"))).toBeAbsent()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Add a server by its address" }))
				.toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Keyed App, Key" })).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(serving(layer, { _tag: "Unavailable" })),
			Effect.runPromise,
		)
	})

	it("says there is no agent service, and offers nothing to connect, where none is set up", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("status")).toHaveText(NO_HOST)
			yield* page
				.expect(HtmlLocator.role("button", { name: "Add a server by its address" }))
				.toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(
				Layer.merge(
					serving(layer, { _tag: "Unavailable" }),
					ModelKeysOf.toLayer(
						Effect.succeed(() =>
							Effect.succeed({
								service: { connected: false, canKeepKeys: false },
								providers: [],
							}),
						),
					),
				),
			),
			Effect.runPromise,
		)
	})

	it("refuses a server whose address is not an https one, and makes none", async () => {
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("button", { name: "Add a server by its address" }))
			yield* page.type(HtmlLocator.label("Server address"), "http://tools.example.com/mcp")
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* page.expect(Locator.text("isn't an https one")).toExist()
			assert.deepStrictEqual(board.connections.list(), [])
		}).pipe(Effect.scoped, Effect.provide(serving(layer, LIST)), Effect.runPromise)
	})

	it("makes the connection for a key app from its address and settings, for the workspace", async () => {
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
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
			[["workspace", "https://eu-west.keyed.example/mcp", "checking"]],
		)
	})

	it("makes the connection for an app that signs in with an account, then goes on to the app's own page", async () => {
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		const went: Array<string> = []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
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
			yield* page.click(HtmlLocator.role("button", { name: "Signing App, Sign-in" }))
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			yield* page.expect(Locator.text("Not yet.")).toExist()
			// the sheet stayed open, and the same press begins it again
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
			yield* page.click(HtmlLocator.role("button", { name: "Signing App, Sign-in" }))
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
		const { board, layer } = world((made) => made.bots.connect(BOT, "Claude", person(BEA, 2)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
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
