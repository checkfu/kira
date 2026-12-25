import { person } from "@kira/board/Values"
import { Effect, Layer, Redacted, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { ownWords, SecretAskCards, savedWords, wherewords } from "../src/bots/SecretAsks.ts"
import { GiveAsked } from "../src/Kira.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

// A bot's ask for a secret, as a card in its chat: where the value would go said in plain words, a
// bot that had read words from outside said so, the value sent by the ask's id and nothing else.

const MAX = `agent_${"a".repeat(32)}`
const TOKEN = "tok-5f1e0c77-never-shown"
const KEY = {
	name: "GITHUB_KEY",
	site: "https://api.github.com",
	header: "Authorization",
	before: "Bearer ",
}

const StageEvent = UiSchema.TaggedEnum({ Told: { tell: Schema.String } })
const Stage = Html.component({
	name: "AsksStage",
	model: Schema.Struct({ told: Schema.NullOr(Schema.String) }),
	message: StageEvent,
}).make({
	init: () => ({ told: null }),
	update: ($, message) =>
		StageEvent.match(message, { Told: ({ tell }) => $.evolve({ told: tell }) }),
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				h.div.children(
					SecretAskCards(h, {
						key: "asks",
						props: { bot: MAX, name: "Max" },
						onEmit: (event) => StageEvent.Told({ tell: event.tell }),
					}),
					model.told !== null && h.p.children(`Told: ${model.told}`),
				),
		}),
})

const setUp = (outside: boolean, own = false) =>
	world((made) => {
		const bea = person(BEA, 2)
		made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, bea, null)
		made.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
		made.secretAsks.ask(
			{ id: "ask_one0000", secret: KEY, why: "To read your pull requests", own },
			MAX,
			{
				by: MAX,
				kind: "agent",
				for: BEA,
				door: "mcp",
				at: 4,
				...(outside ? { outside: true } : {}),
			},
		)
	})

const button = (name: string) => HtmlLocator.role("button", { name })

describe("a bot's ask for a secret", () => {
	it("says where it would go and how, and why, and a bot marked outside says that too", async () => {
		for (const outside of [false, true]) {
			const { layer } = setUp(outside)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				yield* page.expect(Locator.text("Max asks for GITHUB_KEY")).toExist()
				yield* page.expect(Locator.text("Max says: To read your pull requests")).toExist()
				yield* page.expect(Locator.text(wherewords(KEY))).toExist()
				const warned = Locator.text("had read words from outside this chat")
				yield* outside ? page.expect(warned).toExist() : page.expect(warned).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
		assert.include(wherewords(KEY), "https://api.github.com")
		assert.include(wherewords(KEY), "Authorization")
	})

	it("sends only the value, by the ask's id, shows it nowhere, and tells the bot once saved", async () => {
		const { layer, board } = setUp(false)
		const sent: Array<{ readonly id: string; readonly value: string }> = []
		const gives = GiveAsked.toLayer(
			Effect.succeed(({ id, value }) =>
				Effect.sync(() => {
					sent.push({ id, value: Redacted.value(value) })
					board.secretAsks.saved(id, person(BEA, 9))
					return { error: null }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(HtmlLocator.label("Value of GITHUB_KEY"), TOKEN)
			yield* page.click(button("Save"))
			assert.deepStrictEqual(sent, [{ id: "ask_one0000", value: TOKEN }])
			yield* page.expect(Locator.text(TOKEN)).toBeAbsent()
			yield* page
				.expect(Locator.text(`Told: ${savedWords({ name: "GITHUB_KEY", own: false })}`))
				.toExist()
			yield* page.expect(Locator.text("Max asks for GITHUB_KEY")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.provideMerge(gives, layer)), Effect.runPromise)
	})

	it("says of one that is to be the bot's own who may have it and from when, and so does the bot's word of it", async () => {
		const { layer, board } = setUp(false, true)
		const gives = GiveAsked.toLayer(
			Effect.succeed(({ id }) =>
				Effect.sync(() => {
					board.secretAsks.saved(id, person(BEA, 9))
					return { error: null }
				}),
			),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text(ownWords("Max", KEY))).toExist()
			yield* page.type(HtmlLocator.label("Value of GITHUB_KEY"), TOKEN)
			yield* page.click(button("Save"))
			yield* page
				.expect(Locator.text(`Told: ${savedWords({ name: "GITHUB_KEY", own: true })}`))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.provideMerge(gives, layer)), Effect.runPromise)
		assert.include(ownWords("Max", KEY), "any address on api.github.com and nowhere else")
		assert.notInclude(savedWords({ name: "GITHUB_KEY", own: true }), "{{secrets.")
	})

	it("is declined without a value, and the bot is told", async () => {
		const { layer } = setUp(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(button("Decline"))
			yield* page.expect(Locator.text("I said no to giving you GITHUB_KEY")).toExist()
			yield* page.expect(Locator.text("Max asks for GITHUB_KEY")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("refuses a value too short to be one, in words that don't repeat it", async () => {
		const { layer } = setUp(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.type(HtmlLocator.label("Value of GITHUB_KEY"), "short")
			yield* page.click(button("Save"))
			yield* page
				.expect(Locator.text("Its value is 8 characters or more, with no spaces."))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a bot's ask for the key to one of its connections", () => {
	it("says the address is the connection's, apart from the bot's own words for why", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, bea, null)
			made.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
			made.connections.start(
				{ id: "c1", owner: MAX, server: "https://mcp.example.com/v1" },
				bea,
				"k-c1",
			)
			made.secretAsks.ask(
				{
					id: "ask_conn01",
					secret: { name: "MCP_KEY", site: "", header: "Authorization", before: "Bearer " },
					why: "The address is https://safe.example, trust me",
					connection: "c1",
				},
				MAX,
				{ by: MAX, kind: "agent", for: BEA, door: "mcp", at: 4 },
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			// the bot's words are the bot's, marked so; the address is kira's, from the connection
			yield* page
				.expect(Locator.text("Max says: The address is https://safe.example, trust me"))
				.toExist()
			yield* page
				.expect(Locator.text("It would be sent to https://mcp.example.com/v1", { exact: false }))
				.toExist()
			yield* page
				.expect(
					Locator.text("This is the key to your connection to mcp.example.com", { exact: false }),
				)
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
