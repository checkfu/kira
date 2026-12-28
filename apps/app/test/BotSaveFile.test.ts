import { BotFile } from "@kira/board/BotFile"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay, TestFiles } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, it } from "vitest"
import { SaveFile } from "../src/bots/SaveFile.ts"
import { BEA, StageMessage, world } from "./world.ts"

const MAX = `agent_${"d".repeat(32)}`

const Stage = Html.component({
	name: "SaveFileStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => SaveFile(h, { key: "file", props: { of: { _tag: "Bot", id: MAX }, name: "Max" } }),
})

it("saves a bot of one's own as a file, and says what is not in it", async () => {
	const { layer } = world((b) => {
		b.hosted.make(
			{ id: MAX, name: "Max", emoji: "drop-blue", instructions: "Write to ada@example.com." },
			person(BEA, 3),
			null,
		)
	})
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, {})
		yield* page
			.expect(Locator.text("Never in the file: keys and sign-ins", { exact: false }))
			.toExist()
		yield* page.click(HtmlLocator.role("button", { name: "Download as a file" }))
		yield* page
			.expect(Locator.text("An email address in Max's instructions", { exact: false }))
			.toExist()
		const [file] = yield* TestFiles.downloads
		assert.strictEqual(file?.name, "Max.bots.json")
		const text = yield* Effect.promise(async () => (await file?.text()) ?? "")
		const read = yield* Schema.decodeEffect(Schema.fromJsonString(BotFile))(text)
		assert.strictEqual(read.bots[0]?.instructions, "Write to ….")
	}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
})

it("includes a paused watch only when asked and still removes addresses", async () => {
	const { layer } = world((b) => {
		b.hosted.make(
			{ id: MAX, name: "Max", emoji: "drop-blue", instructions: "" },
			person(BEA, 3),
			null,
		)
		b.watches.add(
			{ id: "watch_phrase01", bot: MAX, phrase: "review", prompt: "Tell ada@example.com." },
			person(BEA, 4),
		)
		b.watches.pause("watch_phrase01", true, person(BEA, 5))
	})
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(Stage, {})
		yield* page.click(HtmlLocator.role("switch", { name: "Include paused tasks and watches" }))
		yield* page.click(HtmlLocator.role("button", { name: "Download as a file" }))
		const [file] = yield* TestFiles.downloads
		const text = yield* Effect.promise(async () => (await file?.text()) ?? "")
		const read = yield* Schema.decodeEffect(Schema.fromJsonString(BotFile))(text)
		assert.strictEqual(read.bots[0]?.watches[0]?.prompt, "Tell ….")
	}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
})
