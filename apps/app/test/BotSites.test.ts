import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotSites } from "../src/bots/Sites.ts"
import { BEA, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const field = HtmlLocator.role("textbox", { name: "Website" })
const form = HtmlLocator.role("form", { name: "Block a website" })

describe("the websites a bot may read", () => {
	it("are blocked by name on its page, then allowed, asked about or taken off the list", async () => {
		const { layer, board } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
		})
		const sites = () => board.hosted.get(MAX)?.sites ?? []
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotSites, { bot: MAX, sites: [] })
			yield* page.type(field, "nowhere")
			yield* page.submit(form)
			yield* page.expect(Locator.text("Name a website", { exact: false })).toExist()
			yield* page.type(field, "https://www.example.com/shop")
			yield* page.submit(form)
			assert.deepStrictEqual(sites(), [{ host: "example.com", says: "block" }])
			yield* page.expect(field).toHaveValue("")

			const listed = yield* HtmlPlay.make(BotSites, { bot: MAX, sites: sites() })
			const says = HtmlLocator.role("combobox", { name: "What it does with example.com" })
			yield* listed.expect(says).toHaveValue("block")
			yield* listed.change(says, "ask")
			assert.deepStrictEqual(sites(), [{ host: "example.com", says: "ask" }])
			yield* listed.change(says, "")
			assert.deepStrictEqual(sites(), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
