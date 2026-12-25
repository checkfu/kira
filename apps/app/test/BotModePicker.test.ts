import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotChoices } from "../src/bots/Choices.ts"
import { BEA, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const picker = HtmlLocator.role("combobox", { name: "How it asks" })
const words = (text: string) => Locator.text(text, { exact: false })

describe("how a bot asks", () => {
	it("is one pick on its page, which says what each comes to and sets its trust with it", async () => {
		const { layer, board } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
		})
		await Effect.gen(function* () {
			const first = yield* HtmlPlay.make(BotChoices, { bot: MAX, name: "Max" })
			yield* first.expect(picker).toHaveValue("free")
			yield* first.expect(words("What it writes counts as yours.")).toExist()
			yield* first.expect(HtmlLocator.role("switch", { name: "Trust" })).toBeAbsent()
			yield* first.change(picker, "careful")
			assert.strictEqual(board.hosted.get(MAX)?.mode, "careful")
			assert.strictEqual(board.bots.get(MAX)?.trusted, false)

			const again = yield* HtmlPlay.make(BotChoices, { bot: MAX, name: "Max" })
			yield* again.expect(picker).toHaveValue("careful")
			yield* again.expect(words("every command on its computer")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("has a switch that lets it set up the person's other bots, off until they turn it on", async () => {
		const { layer, board } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotChoices, { bot: MAX, name: "Max" })
			const manages = HtmlLocator.role("switch", { name: "Let it set up your other bots" })
			yield* page.expect(manages).toHaveAttribute("aria-checked", "false")
			yield* page.click(manages)
			yield* page.expect(manages).toBeChecked()
			assert.isTrue(board.hosted.get(MAX)?.mayManage)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("has a switch for the web, a browser and its computer, all on until its person turns one off", async () => {
		const { layer, board } = world((made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotChoices, { bot: MAX, name: "Max" })
			const browser = HtmlLocator.role("switch", { name: "Use a browser" })
			const computer = HtmlLocator.role("switch", { name: "Run commands and write files" })
			yield* page.expect(HtmlLocator.role("switch", { name: "Search the web" })).toBeChecked()
			yield* page.click(browser)
			yield* page.expect(browser).toHaveAttribute("aria-checked", "false")
			yield* page.click(computer)
			yield* page.expect(computer).toHaveAttribute("aria-checked", "false")
			assert.deepStrictEqual(board.hosted.get(MAX)?.toolsOff, ["browser", "computer"])
			yield* page.click(browser)
			yield* page.expect(browser).toBeChecked()
			assert.deepStrictEqual(board.hosted.get(MAX)?.toolsOff, ["computer"])
			// what spends the workspace's money is off until its person turns it on
			const pictures = HtmlLocator.role("switch", { name: "Make pictures" })
			yield* page.expect(pictures).toHaveAttribute("aria-checked", "false")
			yield* page.click(pictures)
			yield* page.expect(pictures).toBeChecked()
			assert.isTrue(board.hosted.get(MAX)?.pictures)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
