import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotConnections } from "../src/bots/BotConnections.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, beaIsMember, StageMessage, world } from "./world.ts"

// What a bot takes of the workspace's connections: its person takes one here, lets it go here,
// and connects an app the workspace has none of yet from the same wall the Connections page shows.

const BOT = `agent_${"c".repeat(32)}`

const Stage = Html.component({
	name: "BotConnectionsStage",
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
					view: () => BotConnections(h, { key: "connections", props: { bot: BOT, name: "Max" } }),
				}),
		}),
})

describe("what a bot may use", () => {
	it("takes a workspace connection for the bot, and lets it go", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Max", person(BEA, 2))
			made.connections.start(
				{ id: "c1", owner: "workspace", server: "https://tools.example.com/mcp" },
				person(BEA, 3),
				"k-c1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("It uses no app yet.")).toExist()
			// not working yet: its row says so, and leads to where it is set up
			yield* page
				.expect(HtmlLocator.role("link", { name: "Checking, in Connections" }))
				.toHaveAttribute("href", "/bots/connections")
			yield* page.click(HtmlLocator.role("switch", { name: "Take https://tools.example.com/mcp" }))
			// taken: the board has it, and the row moved under what it takes
			assert.deepStrictEqual(board.connections.get("c1")?.attached, [BOT])
			yield* page.expect(Locator.text("https://tools.example.com/mcp")).toExist()
			yield* page.click(HtmlLocator.role("switch", { name: "Take https://tools.example.com/mcp" }))
			assert.deepStrictEqual(board.connections.get("c1")?.attached, [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("lets a member's bot take what is connected, and says who connects another", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Max", person(BEA, 2))
			made.connections.start(
				{ id: "c1", owner: "workspace", server: "https://tools.example.com/mcp" },
				person(BEA, 3),
				"k-c1",
			)
			beaIsMember(made)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(HtmlLocator.role("switch", { name: "Take https://tools.example.com/mcp" }))
			assert.deepStrictEqual(board.connections.get("c1")?.attached, [BOT])
			yield* page.expect(HtmlLocator.role("button", { name: "Connect an app" })).toBeDisabled()
			yield* page.expect(Locator.text("Only an admin can do that. Ask Ada.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("tells two accounts of one app apart where a bot takes one", async () => {
		const server = "https://mail.example.com/mcp"
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Max", person(BEA, 2))
			for (const [id, label] of [
				["c1", "Work"],
				["c2", "Home"],
			] as const) {
				made.connections.start({ id, owner: "workspace", server, label }, person(BEA, 3), id)
			}
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text(`${server} · Work`)).toExist()
			yield* page.click(HtmlLocator.role("switch", { name: `Take ${server} · Home` }))
			assert.deepStrictEqual(
				["c1", "c2"].map((id) => board.connections.get(id)?.attached),
				[[], [BOT]],
			)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("names whose account each connection runs under, and offers nobody another person's own", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Max", person(BEA, 2))
			made.connections.start(
				{
					id: "c-team",
					owner: "workspace",
					server: "https://team.example.com/mcp",
				},
				person(BEA, 3),
				"k-team",
			)
			made.people.invite("vivian@example.com", person(BEA, 4))
			made.people.join("vivian@example.com", "Vivian", person("vivian@example.com", 5))
			// connecting an app for the whole workspace is an admin's
			made.people.setRole("vivian@example.com", "admin", person(BEA, 5))
			made.connections.start(
				{
					id: "c-viv",
					owner: "workspace",
					server: "https://mail.example.com/mcp",
					ownAccount: "vivian@example.com",
				},
				person("vivian@example.com", 6),
				"k-viv",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			// each row names the account it runs under before any is taken
			yield* page.expect(Locator.text("Team account")).toExist()
			yield* page.expect(Locator.text("Vivian's account")).toExist()
			const team = HtmlLocator.role("switch", { name: "Take https://team.example.com/mcp" })
			const viv = HtmlLocator.role("switch", { name: "Take https://mail.example.com/mcp" })
			yield* page.click(team)
			yield* page.expect(viv).toHaveCount(0)
			yield* page.expect(Locator.text("Only Vivian's bots can use it.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says once, under what it uses, why it asks while an app may bring it words from outside", async () => {
		const { layer } = world((made) => {
			made.hosted.make(
				{ id: BOT, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 2),
				null,
			)
			made.connections.start(
				{ id: "c1", owner: "workspace", server: "https://mail.example.com/mcp" },
				person(BEA, 3),
				"k-c1",
			)
			made.connections.checked(
				"c1",
				{
					attempt: 1,
					ok: true,
					tools: [{ name: "search", description: "Finds mail.", readOnly: true }],
				},
				4,
			)
			made.connections.confirm(
				"c1",
				made.connections.get("c1")?.foundDigest ?? "",
				["search"],
				person(BEA, 5),
				"k-confirm",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			const why = Locator.text("mail.example.com may bring it words from outside", { exact: false })
			const take = HtmlLocator.role("switch", { name: "Take https://mail.example.com/mcp" })
			// connected for the workspace alone, it is no reason to ask
			yield* page.expect(why).toHaveCount(0)
			yield* page.click(take)
			yield* page.expect(why).toHaveCount(1)
			yield* page.click(take)
			yield* page.expect(why).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("reads a connection the bot was given, and connects a server by its address from the same wall", async () => {
		const { board, layer } = world((made) => {
			made.bots.connect(BOT, "Max", person(BEA, 2))
			made.connections.start(
				{ id: "c-own", owner: BOT, server: "https://own.example.com/mcp" },
				person(BEA, 3),
				"k-own",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			// its own one reads with nothing to take: the switch is on the workspace's alone
			yield* page.expect(Locator.text("this bot's own")).toExist()
			assert.strictEqual(board.connections.get("c-own")?.attached.length, 0)
			// the wall opens in the sheet, with the tile for a server by its address as the Connections
			// page has it: the form it opens is the same one, so no page dead-ends
			yield* page.click(HtmlLocator.role("button", { name: "Connect an app" }))
			yield* page.expect(Locator.text("Connect an app for Max")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Add a server by its address" }))
			yield* page.type(HtmlLocator.label("Server address"), "https://tools.example.com/mcp")
			// what the press does for this bot is said before it
			yield* page
				.expect(Locator.text("Max will be able to use it, once you have confirmed its tools."))
				.toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Connect" }))
			// it is the workspace's connection, made from a bot's page; the wall is back for another
			assert.deepStrictEqual(
				board.connections
					.list()
					.map((each) => each.owner)
					.toSorted(),
				["workspace", BOT].toSorted(),
			)
			yield* page.expect(HtmlLocator.label("Search apps")).toExist()
			// and the bot has it already: there is no second step
			assert.deepStrictEqual(
				board.connections.list().find((each) => each.owner === "workspace")?.attached,
				[BOT],
			)
			yield* page.expect(Locator.text("Also connected for the workspace:")).toHaveCount(0)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
