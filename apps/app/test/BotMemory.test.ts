import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, it } from "vitest"
import { Memory } from "../src/bots/Memory.ts"
import { SaveBotNote } from "../src/Kira.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { BEA, StageMessage, world } from "./world.ts"

const bot = `agent_${"d".repeat(32)}`
const actor = { by: bot, kind: "agent", for: BEA, door: "mcp", at: 6 } as const
const seeded = () =>
	world((board) => {
		board.hosted.make({ id: bot, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 3), null)
		board.hosted.made(bot, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 4)
		board.botNotes.remember("a.md", "First version", actor)
		board.botNotes.remember("b.md", "Other note", actor)
	})
const TheMemory = Html.component({
	name: "TheMemory",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			LiveIssues(h, { key: "live" }),
			Memory(h, { key: "memory", props: { bot, name: "Max" } }),
		),
})
const button = (name: string) => HtmlLocator.role("button", { name })
const field = HtmlLocator.label("Its text")
it("follows clean revisions but keeps the author's base and words through a conflicting save", async () => {
	const { board, layer, pulse } = seeded()
	const refresh = Effect.gen(function* () {
		yield* pulse
		yield* TestHost.settle
		yield* TestClock.adjust("2 seconds")
		yield* TestHost.settle
	})
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheMemory, {})
		yield* page.click(button("Read and edit a.md"))
		board.botNotes.remember("a.md", "First update", { ...actor, at: 7 })
		yield* refresh
		yield* page.expect(field).toHaveValue("First update")
		yield* page.type(field, "My draft")
		board.botNotes.remember("a.md", "Later update", { ...actor, at: 8 })
		yield* refresh
		yield* page.expect(Locator.text("Later update")).toExist()
		yield* page.click(button("Save note"))
		assert.strictEqual(board.botNotes.get(bot, BEA, "a.md")?.text, "Later update")
		yield* page.expect(field).toHaveValue("My draft")
		yield* page.click(button("Use latest as base"))
		yield* page.type(field, "Reviewed update")
		yield* page.click(button("Save note"))
		assert.strictEqual(board.botNotes.get(bot, BEA, "a.md")?.text, "Reviewed update")
	}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestClock.layer())), Effect.runPromise)
})
it("keeps an unsaved draft when undoing a change to another note", async () => {
	const { board, layer } = seeded()
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheMemory, {})
		yield* page.click(button("Read and edit a.md"))
		yield* page.type(field, "My draft")
		yield* page.click(button("Changes"))
		yield* page.click(button("Undo the change to b.md"))
		assert.isUndefined(board.botNotes.get(bot, BEA, "b.md"))
		yield* page.expect(field).toHaveValue("My draft")
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})

it("says which note has lapsed, and restores it", async () => {
	const { board, layer } = seeded()
	board.botNotes.remember("trip.md", "In Lisbon", actor, "1970-01-01")
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheMemory, {})
		yield* page.expect(Locator.text("Lapsed after Jan 1, 1970")).toExist()
		yield* page.click(button("Read and edit trip.md"))
		yield* page.click(button("Restore"))
		assert.isNull(board.botNotes.get(bot, BEA, "trip.md")?.until)
		yield* page.expect(button("Restore")).toBeAbsent()
		yield* page.expect(Locator.text("Lapsed after Jan 1, 1970")).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})

it("keeps newer typing when an earlier save completes", async () => {
	const { board, layer } = seeded()
	const held = Deferred.makeUnsafe<void>()
	const delayed = SaveBotNote.toLayer(
		Effect.succeed(({ bot, path, text, base }) =>
			Effect.map(Deferred.await(held), () =>
				board.botNotes.save(bot, path, text, base, person(BEA, 8)),
			),
		),
	)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheMemory, {})
		yield* page.click(button("Read and edit a.md"))
		yield* page.type(field, "Saving this")
		yield* page.click(button("Save note"))
		yield* page.type(field, "More typing")
		yield* Deferred.succeed(held, undefined)
		yield* TestHost.settle
		assert.strictEqual(board.botNotes.get(bot, BEA, "a.md")?.text, "Saving this")
		yield* page.expect(field).toHaveValue("More typing")
		yield* page.click(button("Save note"))
		yield* TestHost.settle
		assert.strictEqual(board.botNotes.get(bot, BEA, "a.md")?.text, "More typing")
	}).pipe(Effect.scoped, Effect.provide([layer, delayed]), Effect.runPromise)
})

it("opens a body match and refreshes the search after save and undo", async () => {
	const { board, layer } = seeded()
	const text = "# Meeting\nFocus on waterfall"
	board.botNotes.remember("minutes.md", text, actor)
	await Effect.gen(function* () {
		const page = yield* HtmlPlay.make(TheMemory, {})
		yield* page.type(HtmlLocator.label("Search notes"), "waterfall")
		yield* page.click(button("Search"))
		yield* page.expect(button("Read and edit a.md")).toBeAbsent()
		yield* page.click(button("Read and edit minutes.md"))
		yield* page.expect(field).toHaveValue(text)
		yield* page.type(field, "A new decision")
		yield* page.click(button("Save note"))
		yield* page.expect(Locator.text("No notes match “waterfall”.")).toExist()
		yield* page.click(button("Changes"))
		yield* page.click(button("Undo the change to minutes.md"))
		yield* page.expect(button("Read and edit minutes.md")).toExist()
	}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
})
