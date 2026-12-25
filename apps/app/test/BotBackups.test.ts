import { person } from "@kira/board/Values"
import { Effect } from "effect"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { BotBackups } from "../src/bots/Backups.ts"
import { BEA, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`
const MODELS = ["house/a", "house/b", "house/c"]

const max = (models: ReadonlyArray<string> = MODELS) =>
	world((board) => {
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
	}, models)
const picker = (name: string) => HtmlLocator.role("combobox", { name })

describe("a bot's backup models", () => {
	it("are picked one after another on its page, never the model it runs on, and taken out", async () => {
		const { layer, board } = max()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotBackups, { bot: MAX, model: null, backups: [] })
			yield* page.expect(picker("Backup model")).toHaveValue("")
			yield* page.expect(HtmlLocator.role("option", { name: "A · house" })).toBeAbsent()
			yield* page.expect(picker("Second backup")).toBeAbsent()
			yield* page.change(picker("Backup model"), "house/b")
			assert.deepStrictEqual(board.hosted.get(MAX)?.backups, ["house/b"])

			const again = yield* HtmlPlay.make(BotBackups, {
				bot: MAX,
				model: null,
				backups: ["house/b"],
			})
			yield* again.expect(Locator.text("goes back an hour later", { exact: false })).toExist()
			yield* again.change(picker("Second backup"), "house/c")
			assert.deepStrictEqual(board.hosted.get(MAX)?.backups, ["house/b", "house/c"])

			const both = yield* HtmlPlay.make(BotBackups, {
				bot: MAX,
				model: null,
				backups: ["house/b", "house/c"],
			})
			yield* both.expect(picker("Third backup")).toBeAbsent()
			yield* both.change(picker("Backup model"), "")
			assert.deepStrictEqual(board.hosted.get(MAX)?.backups, ["house/c"])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says which of them can't take over from the model it has now", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(BotBackups, {
				bot: MAX,
				model: "house/a",
				backups: ["other/x"],
			})
			yield* page.expect(Locator.text("can't take over", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(max().layer), Effect.runPromise)
	})
})
