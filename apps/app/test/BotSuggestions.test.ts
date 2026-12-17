import { actorOf } from "@kira/board/Bots"
import { makeDoor } from "@kira/board/Door"
import type { Command } from "@kira/board/DoorSchemas"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { CheckIn, Suggestions } from "../src/bots/Suggestions.ts"
import { BEA, StageMessage, world } from "./world.ts"

// What a bot suggests shows in its conversation as a card: one press makes it, and one undoes it.

const MAX = `agent_${"a".repeat(32)}`
const OWL = `agent_${"b".repeat(32)}`

const Stage = Html.component({
	name: "SuggestionsStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.div.children(
			Suggestions(h, { key: "cards", props: { bot: MAX } }),
			CheckIn(h, { key: "check-in", props: { bot: MAX, name: "Max" } }),
		),
})

/** Bea's bots Max and Owl, and what Max suggested at the door. */
const suggested = (
	calls: ReadonlyArray<{ readonly command: Command; readonly input: Schema.Json }>,
) =>
	world((made) => {
		for (const [id, name] of [
			[MAX, "Max"],
			[OWL, "Owl"],
		] as const) {
			made.hosted.make({ id, name, emoji: "🦊", instructions: "" }, person(BEA, 2), null)
			made.hosted.made(id, { agent: `host-${name}`, vault: "vlt", keyDigest: `d-${name}` }, 3)
		}
		made.issues.file({ id: "i1", title: "Fix the crash" }, person(BEA, 4), "file")
		const door = makeDoor(made, true)
		calls.forEach(({ command, input }, index) => {
			door.act(
				{ command, input, key: `k${index}` },
				{
					actor: actorOf(BEA, MAX, "mcp", 10 + index),
					link: (path) => path,
					newId: (type) => `${type}_${index}`,
				},
			)
		})
	})

const button = (name: string) => HtmlLocator.role("button", { name })

describe("what a bot suggests, in its conversation", () => {
	it("is a task its person adds with one press, and takes back with Undo", async () => {
		const { board, layer } = suggested([
			{
				command: "TaskSuggest",
				input: {
					what: "List what is due.",
					cron: "0 9 * * 1-5",
					timezone: "UTC",
					why: "You ask me each morning.",
				},
			},
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Suggested automation")).toExist()
			yield* page
				.expect(Locator.text("Every weekday at 9:00 (UTC). You ask me each morning."))
				.toExist()
			assert.deepStrictEqual(board.tasks.of(MAX, BEA), [])
			yield* page.click(button("Add: List what is due."))
			yield* page.expect(Locator.text("Added to its automations")).toExist()
			// added, it is an automation now, as TaskAdd makes one: no task of its own any more
			const [made] = board.automations.list()
			assert.deepStrictEqual([made?.madeByBot, made?.on], [MAX, true])
			const version = board.automations.version(made?.id ?? "", made?.live ?? 0)
			assert.deepStrictEqual(version?.definition.steps.chat, {
				kind: "chat",
				prompt: "List what is due.",
				bot: MAX,
				runsIn: "chat",
				next: null,
			})
			yield* page.click(button("Undo: List what is due."))
			yield* page.expect(button("Add: List what is due.")).toExist()
			// Undo puts the automation away, as TaskRemove does
			assert.deepStrictEqual(
				board.automations.list(true).map((each) => [each.madeByBot, each.archived]),
				[[MAX, true]],
			)
			assert.deepStrictEqual(board.tasks.of(MAX, BEA), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("is an issue it would take, given to it by Go ahead, and left by Not now", async () => {
		const { board, layer } = suggested([
			{ command: "WorkOffer", input: { issue: "KIR-1", plan: "Find it, then fix it." } },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(HtmlLocator.role("link", { name: "KIR-1 Fix the crash" })).toExist()
			yield* page.expect(Locator.text("Find it, then fix it.")).toExist()
			yield* page.click(button("Go ahead: KIR-1 Fix the crash"))
			yield* page.expect(Locator.text("Given to it: it starts on it now")).toExist()
			assert.strictEqual(board.issues.get("i1")?.delegate, MAX)
			yield* page.click(button("Undo: KIR-1 Fix the crash"))
			yield* page.expect(button("Not now: KIR-1 Fix the crash")).toExist()
			assert.isNull(board.issues.get("i1")?.delegate)
			yield* page.click(button("Not now: KIR-1 Fix the crash"))
			yield* page.expect(Locator.text("You said not now")).toExist()
			assert.isNull(board.issues.get("i1")?.delegate)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("says why when the issue went to someone's hands first", async () => {
		const { board, layer } = suggested([
			{ command: "WorkOffer", input: { issue: "KIR-1", plan: "Find it." } },
		])
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(button("Go ahead: KIR-1 Fix the crash")).toExist()
			const status = board.issues.get("i1")?.status ?? ""
			board.issues.edit("i1", "status", status, "done", person(BEA, 20), "done")
			yield* page.click(button("Go ahead: KIR-1 Fix the crash"))
			yield* page.expect(Locator.text("That issue is done, or the bot has it already.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

describe("a bot's check-in", () => {
	it("is off until switched on, and says whose place it takes", async () => {
		const { board, layer } = suggested([])
		board.botSuggestions.setCheckIn(OWL, true, "UTC", person(BEA, 5))
		const on = HtmlLocator.role("switch", { name: "Check in with me on weekday mornings" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(on).toHaveAttribute("aria-checked", "false")
			yield* page
				.expect(Locator.text("Owl checks in now. Turn this on and Max does instead."))
				.toExist()
			yield* page.click(on)
			yield* page.expect(on).toHaveAttribute("aria-checked", "true")
			assert.deepStrictEqual(
				[board.tasks.of(MAX, BEA).length, board.tasks.of(OWL, BEA).length],
				[1, 0],
			)
			yield* page.click(on)
			yield* page.expect(on).toHaveAttribute("aria-checked", "false")
			assert.deepStrictEqual(board.tasks.of(MAX, BEA), [])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
