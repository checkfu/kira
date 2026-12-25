import type { CatalogDetail } from "@kira/board/Catalog"
import { WORKSPACE } from "@kira/board/Connections"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CatalogEntryOf } from "../src/bots/ConnectApp.ts"
import { connectedWords, ConnectionOfferCards, notNowWords } from "../src/bots/ConnectionOffers.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, world } from "./world.ts"

// A bot's offer to use an app, as a card in its chat: the app as the service names it, the bot's
// reason, and Connect or Not now. Connecting is the form any app has, for this bot; the card stays
// until its tools are confirmed, and then the bot is told.

const MAX = `agent_${"a".repeat(32)}`
const NOTES: CatalogDetail = {
	id: "notes",
	name: "Notes App",
	domain: "notes.example",
	categories: [],
	how: "open",
	url: "https://notes.example/mcp",
	settings: [],
	header: null,
	permissions: null,
}

const StageEvent = UiSchema.TaggedEnum({ Told: { tell: Schema.String } })
const Stage = Html.component({
	name: "OffersStage",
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
					ConnectionOfferCards(h, {
						key: "offers",
						props: { bot: MAX, name: "Max" },
						onEmit: (event) => StageEvent.Told({ tell: event.tell }),
					}),
					model.told !== null && h.p.children(`Told: ${model.told}`),
				),
		}),
})

/** A workspace where Max has offered the notes app; `more` is what else is there before. */
const setUp = (
	more: (board: Parameters<NonNullable<Parameters<typeof world>[0]>>[0]) => void = () => {},
	outside = false,
) => {
	const made = world((board) => {
		const bea = person(BEA, 2)
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, bea, null)
		board.hosted.made(MAX, { agent: "agent_host_1", vault: "vlt_1", keyDigest: "d1" }, 3)
		board.connectionOffers.offer(
			{
				id: "offer_one0000",
				app: "notes",
				name: "Notes App",
				address: "notes.example",
				why: "To read the notes you asked about",
			},
			{
				by: MAX,
				kind: "agent",
				for: BEA,
				door: "mcp",
				at: 4,
				...(outside ? { outside: true } : {}),
			},
		)
		more(board)
	})
	return {
		board: made.board,
		layer: Layer.merge(
			made.layer,
			CatalogEntryOf.toLayer(Effect.succeed(() => Effect.succeed(NOTES))),
		),
	}
}

const button = (name: string) => HtmlLocator.role("button", { name })
const card = Locator.text("Max asks to use Notes App")

describe("a bot's offer to use an app", () => {
	it("says what it is and why, and that a bot had read words from outside", async () => {
		for (const outside of [false, true]) {
			const { layer } = setUp(undefined, outside)
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Stage, {})
				yield* page.expect(card).toExist()
				yield* page.expect(Locator.text("Max says: To read the notes you asked about")).toExist()
				yield* page.expect(Locator.text("notes.example", { exact: false })).toExist()
				const warned = Locator.text("read words from outside before asking", { exact: false })
				yield* outside ? page.expect(warned).toExist() : page.expect(warned).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	it("connects it for that bot in the usual form, and keeps the card for what is left", async () => {
		const { board, layer } = setUp()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(button("Connect"))
			assert.deepStrictEqual(board.connections.list(), [])
			yield* page.click(
				Locator.inside(HtmlLocator.role("dialog"), HtmlLocator.role("button", { name: "Connect" })),
			)
			assert.deepStrictEqual(
				board.connections.list().map((each) => [each.catalogId, each.attached]),
				[["notes", [MAX]]],
			)
			yield* page.expect(button("Finish connecting")).toExist()
			yield* page.expect(Locator.text("Told:", { exact: false })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("ends once its tools are confirmed there, and the bot is told", async () => {
		const { board, layer } = setUp((made) => {
			const bea = person(BEA, 5)
			const begun = made.connections.start(
				{ id: "c1", owner: WORKSPACE, server: NOTES.url, kind: "api", catalogId: "notes" },
				bea,
				"k-c1",
			)
			made.connectionOffers.begun("offer_one0000", begun, bea, "k-c1")
			made.connections.listed("c1", [{ name: "search", description: "Finds", readOnly: true }], 6)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(button("Finish connecting"))
			yield* page.click(button("Use this tool"))
			yield* page.expect(Locator.text(`Told: ${connectedWords("Notes App")}`)).toExist()
			yield* page.expect(card).toBeAbsent()
			assert.strictEqual(board.connections.get("c1")?.state, "working")
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("gives the bot the one the workspace has already", async () => {
		const { board, layer } = setUp((made) => {
			made.connections.start(
				{ id: "team", owner: WORKSPACE, server: NOTES.url, catalogId: "notes" },
				person(BEA, 5),
				"k-team",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(button("Let Max use it"))
			assert.deepStrictEqual(board.connections.get("team")?.attached, [MAX])
			yield* page.expect(button("Finish connecting")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is put off without connecting anything, and the bot is told", async () => {
		const { board, layer } = setUp()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(button("Not now"))
			yield* page.expect(Locator.text(`Told: ${notNowWords("Notes App")}`)).toExist()
			yield* page.expect(card).toBeAbsent()
			assert.deepStrictEqual(board.connections.list(), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
