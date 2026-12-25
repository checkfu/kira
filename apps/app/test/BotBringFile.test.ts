import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestFiles } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { Bring } from "../src/bots/Bring.ts"
import { BEA, StageMessage, world } from "./world.ts"

const Stage = Html.component({
	name: "BringStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Bring(h, { key: "bring", props: {} }),
})

const MAX = {
	name: "Max",
	look: "blob-orange",
	purpose: "Keeps the week",
	instructions: "Say what closed.",
	tasks: [{ prompt: "Write the report", cron: "0 9 * * 1" }],
	watches: [{ kind: "phrase", prompt: "Look into it", phrase: "outage" }],
	apps: ["mcp.example.com"],
}
const picked = (file: unknown) =>
	new File([JSON.stringify(file)], "Max.bots.json", { type: "application/json" })
const said = (words: string) => Locator.text(words, { exact: false })
/** A model is what says a workspace has a host to run a bot on. */
const HOST = ["a-model"]
const input = HtmlLocator.label("Bring in a file")

describe("bringing in a file of bots", () => {
	it("shows all of it, and makes the bot only on a yes", async () => {
		const { layer, board } = world(() => {}, HOST)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.change(input, { files: [picked({ "kira-bots": 1, bots: [MAX] })] })
			yield* page.expect(said("Say what closed.")).toExist()
			yield* page.expect(said("Every Monday at 9:00: Write the report")).toExist()
			yield* page.expect(said(`When a message says "outage": Look into it`)).toExist()
			yield* page.expect(said("mcp.example.com")).toExist()
			assert.lengthOf(board.hosted.of(BEA), 0)
			yield* page.click(HtmlLocator.role("button", { name: "Bring in" }))
			yield* page.expect(said("Say what closed.")).toBeAbsent()
			const [bot] = board.hosted.of(BEA)
			assert.deepInclude(bot, { name: "Max", mode: "careful", mayWrite: false })
			// the same file again says so before anything is made twice
			yield* page.change(input, { files: [picked({ "kira-bots": 1, bots: [MAX] })] })
			yield* page.expect(said("You brought this same file in before")).toExist()
			assert.lengthOf(board.hosted.of(BEA), 1)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
	})

	it("says why a file can't be read, and makes nothing", async () => {
		const { layer, board } = world(() => {}, HOST)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.change(input, { files: [picked({ "kira-bots": 1, bots: [] })] })
			yield* page.expect(said("That isn't a file of bots kira can read")).toExist()
			assert.lengthOf(board.hosted.of(BEA), 0)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
	})
})
