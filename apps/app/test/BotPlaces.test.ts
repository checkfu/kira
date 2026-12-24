import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { movedSection } from "../src/bots/SectionHead.ts"
import { BotsSidebar } from "../src/bots/Sidebar.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// A person orders their bots: pinned at the top, in sections of their own, or marked unread to come
// back to. Each is kept: a sidebar drawn again has it.

const MAX = `agent_${"d".repeat(32)}`
const OWL = `agent_${"e".repeat(32)}`
const CHAT = `chat_${"1".repeat(32)}`

const Stage = Html.component({
	name: "PlacesStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				NowProvider(h, {
					key: "now",
					view: () =>
						BotsSidebar(h, {
							key: "sidebar",
							props: { bot: null, chat: null, group: null, page: null },
						}),
				}),
		}),
})

const twoBots = () =>
	world((board) => {
		for (const [id, name] of [
			[MAX, "Max"],
			[OWL, "Owl"],
		] as const) {
			board.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, 3), null)
			board.hosted.made(id, { agent: `host-${name}`, vault: "v", keyDigest: name }, 4)
		}
		board.hosted.startChat({ id: CHAT, bot: MAX, text: "Hello", main: true }, person(BEA, 5))
		board.hosted.attach(CHAT, "run_1", 6)
		board.hosted.stood(CHAT, "working", 7)
		board.hosted.stood(CHAT, "idle", 8)
		board.hosted.seen(CHAT, 8, person(BEA, 9))
	})

const options = (name: string) => HtmlLocator.role("button", { name: `Options for ${name}` })
const item = (name: string) => HtmlLocator.role("menuitem", { name })
const region = (name: string) => HtmlLocator.role("region", { name })
const rowIn = (section: string, name: RegExp) =>
	Locator.inside(region(section), HtmlLocator.role("link", { name }))

describe("a person's order of their bots", () => {
	it("pins one, and lets it go", async () => {
		const { layer, board } = twoBots()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.click(options("Owl"))
			yield* page.click(item("Pin"))
			yield* page.expect(rowIn("Pinned", /^Owl/u)).toExist()
			yield* page.expect(rowIn("Pinned", /^Max/u)).toBeAbsent()

			const again = yield* HtmlPlay.make(Stage, {})
			yield* again.expect(rowIn("Pinned", /^Owl/u)).toExist()
			yield* again.click(options("Owl"))
			yield* again.click(item("Unpin"))
			yield* again.expect(region("Pinned")).toBeAbsent()
			assert.isEmpty(board.botPlaces.of(BEA).places)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("puts one in a section, folds it, and takes the section away", async () => {
		const { layer, board } = twoBots()
		board.botPlaces.change(
			{ _tag: "SectionMade", id: "s1", name: "Work", item: MAX },
			person(BEA, 10),
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(rowIn("Work", /^Max/u)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Work" }))
			yield* page.expect(rowIn("Work", /^Max/u)).toBeAbsent()
			assert.isTrue(board.botPlaces.of(BEA).sections[0]?.folded)
			yield* page.click(HtmlLocator.role("button", { name: "Options for the section Work" }))
			yield* page.click(item("Remove section"))
			yield* page.expect(region("Work")).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: /^Max/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("marks one unread, to come back to", async () => {
		const { layer, board } = twoBots()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			// a bot nobody has talked to has nothing to mark
			yield* page.click(options("Owl"))
			yield* page.expect(item("Mark unread")).toBeAbsent()
			yield* page.click(options("Owl"))
			yield* page.click(options("Max"))
			yield* page.click(item("Mark unread"))
			yield* page.expect(HtmlLocator.role("img", { name: "Unread" })).toHaveCount(1)
			assert.strictEqual(board.hosted.chat(CHAT)?.unreadAt, 8)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("moves a section a place, and no further than the ends", () => {
		assert.deepStrictEqual(movedSection(["a", "b", "c"], "c", -1), ["a", "c", "b"])
		assert.deepStrictEqual(movedSection(["a", "b"], "a", -1), ["a", "b"])
	})
})
