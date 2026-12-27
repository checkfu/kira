import type { Board } from "@kira/board/Board"
import { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { MakeSharedNote, SaveAboutMe } from "../src/Kira.ts"
import { SharedNotes } from "../src/bots/SharedNotes.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Shared notes: what every bot here reads, written by an admin and proposed by
// anyone else, and what a person says of themselves to their own bots.

const MAX = `agent_${"a".repeat(32)}`

const Stage = Html.component({
	name: "SharedNotesStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => SharedNotes(h, { key: "shared", props: {} }),
})

const seeded = (seed: (made: Board) => void) =>
	world(
		(made) => {
			made.hosted.make(
				{ id: MAX, name: "Max", emoji: "🦊", instructions: "" },
				person(BEA, 3),
				null,
			)
			made.hosted.made(MAX, { agent: "host", vault: "vlt", keyDigest: "d" }, 4)
			seed(made)
		},
		["anthropic/model-1"],
	)
const button = (name: string) => HtmlLocator.role("button", { name })
const field = (name: string) => HtmlLocator.role("textbox", { name })
const TEXT = "What every bot should know"

describe("the Shared notes page", () => {
	it("holds the note during save and returns the draft on failure", async () => {
		const { layer } = seeded(() => undefined)
		const answer = Deferred.makeUnsafe<never, Refused>()
		const save = MakeSharedNote.toLayer(Effect.succeed(() => Deferred.await(answer)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(button("New note"))
			const editor = field(TEXT)
			yield* page.type(editor, "Answer in one line.")
			yield* page.click(button("Save note"))
			yield* page.expect(editor).toBeAbsent()
			yield* Deferred.fail(answer, new Refused({ tag: "Unavailable", message: "Offline" }))
			yield* TestHost.settle
			yield* page.expect(editor).toHaveValue("Answer in one line.")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, save)), Effect.runPromise)
	})

	it("holds the personal note during save and returns the draft on failure", async () => {
		const { layer } = seeded(() => undefined)
		const answer = Deferred.makeUnsafe<never, Refused>()
		const save = SaveAboutMe.toLayer(Effect.succeed(() => Deferred.await(answer)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			const editor = field("About you")
			yield* page.type(editor, "I am in Porto")
			yield* page.click(button("Save about you"))
			yield* page.expect(editor).toBeAbsent()
			yield* Deferred.fail(answer, new Refused({ tag: "Unavailable", message: "Offline" }))
			yield* TestHost.settle
			yield* page.expect(editor).toHaveValue("I am in Porto")
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, save)), Effect.runPromise)
	})

	it("begins with the rules, saves them, and undoes a change", async () => {
		const { layer, board } = seeded(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(button("New note"))
			yield* page.expect(field("Path")).toHaveValue("rules.md")
			yield* page.click(button("Save note"))
			yield* page.expect(Locator.text("A shared note is one to 8,000 characters.")).toExist()
			yield* page.type(field(TEXT), "Answer in one line.")
			yield* page.click(button("Save note"))
			yield* TestHost.settle
			assert.strictEqual(board.sharedNotes.forBot(null).rules?.text, "Answer in one line.")
			yield* page.click(HtmlLocator.role("button", { name: /^rules\.md/u }))
			yield* TestHost.settle
			yield* page.click(button("Change"))
			yield* page.type(field(TEXT), "Answer in two.")
			yield* page.click(button("Save note"))
			yield* TestHost.settle
			yield* page.click(button("Undo: Bea changed it"))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.sharedNotes.forBot(null).rules?.text, "Answer in one line.")
	})

	it("shows what a note says now when it changed under who is writing, and lets them write over it", async () => {
		const { layer, board } = seeded((made) => {
			made.sharedNotes.make({ id: "n1", path: "rules.md", text: "One line." }, person(BEA, 5), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: /^rules\.md/u }))
			yield* TestHost.settle
			yield* page.click(button("Change"))
			yield* page.type(field(TEXT), "Mine.")
			board.sharedNotes.save(
				{
					id: "n1",
					was: { path: "rules.md", text: "One line." },
					to: { path: "rules.md", text: "Theirs." },
				},
				person(BEA, 6),
				"k2",
			)
			yield* page.click(button("Save note"))
			yield* TestHost.settle
			assert.strictEqual(board.sharedNotes.get("n1")?.text, "Theirs.")
			yield* page.expect(HtmlLocator.role("group", { name: "What it says now" })).toExist()
			yield* page.expect(field(TEXT)).toHaveValue("Mine.")
			yield* page.click(button("Keep mine"))
			yield* page.expect(HtmlLocator.role("group", { name: "What it says now" })).toBeAbsent()
			yield* page.click(button("Save note"))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.sharedNotes.get("n1")?.text, "Mine.")
	})

	it("shows what a bot proposes, warns when it had read outside words, and adds it on a press", async () => {
		const { layer, board } = seeded((made) => {
			made.sharedNotes.propose(
				{ id: "p1", path: "rules.md", text: "Never mention prices." },
				{ by: MAX, kind: "agent", for: BEA, door: "mcp", at: 5, outside: true },
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("Never mention prices.")).toExist()
			yield* page.expect(Locator.text("words from outside the team", { exact: false })).toExist()
			yield* page.click(button("Add rules.md"))
			yield* TestHost.settle
			yield* page.expect(button("Add rules.md")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.sharedNotes.forBot(null).rules?.text, "Never mention prices.")
	})

	it("keeps what the person says of themselves, and goes back to what it was", async () => {
		const { layer, board } = seeded((made) => {
			made.sharedNotes.aboutSave("I am in Lisbon", "", person(BEA, 5))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* TestHost.settle
			yield* page.type(field("About you"), "I am in Porto")
			yield* page.click(button("Save about you"))
			yield* TestHost.settle
			assert.strictEqual(board.sharedNotes.forBot(BEA).about, "I am in Porto")
			yield* page.click(button("Go back to what it was"))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.sharedNotes.forBot(BEA).about, "I am in Lisbon")
	})
})
