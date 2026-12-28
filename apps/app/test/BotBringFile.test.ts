import { person } from "@kira/board/Values"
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
	watches: [{ kind: "phrase", prompt: "Look into it", phrase: "outage", runsIn: "chat" }],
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
			yield* page
				.expect(said(`When a message says "outage": Look into it · in chats of its own`))
				.toExist()
			yield* page.expect(said("mcp.example.com")).toExist()
			assert.lengthOf(board.hosted.of(BEA), 0)
			yield* page.click(HtmlLocator.role("button", { name: "Bring in" }))
			yield* page.expect(said("Say what closed.")).toBeAbsent()
			const [bot] = board.hosted.of(BEA)
			assert.deepInclude(bot, {
				name: "Max",
				mode: "careful",
				mayWrite: false,
				toolsOff: ["web", "browser", "computer"],
			})
			// the same file again says so before anything is made twice
			yield* page.change(input, { files: [picked({ "kira-bots": 1, bots: [MAX] })] })
			yield* page.expect(said("You brought this same file in before")).toExist()
			assert.lengthOf(board.hosted.of(BEA), 1)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
	})

	it("shows how a page is watched, who answers in a group, and what can't be seen", async () => {
		const page = { url: "https://status.example.com/", every: 60, pick: "down" }
		const ivy = {
			name: "Ivy",
			look: "drop-blue",
			instructions: "Be kind.\u200B",
			watches: [{ kind: "page", prompt: "Tell me", page }],
		}
		const group = { title: "Crew", lead: 1, answers: "everyone", instructions: "Be brief." }
		const { layer } = world(() => {}, HOST)
		await Effect.gen(function* () {
			const stage = yield* HtmlPlay.make(Stage, {})
			yield* stage.change(input, {
				files: [picked({ "kira-bots": 1, bots: [MAX, ivy], group })],
			})
			yield* stage
				.expect(
					said(
						'When a line that says "down" on https://status.example.com/ changes, read every hour: Tell me · in your conversation',
					),
				)
				.toExist()
			yield* stage.expect(said("led by Ivy")).toExist()
			yield* stage.expect(said("Every bot answers, in turn")).toExist()
			yield* stage.expect(said("what Ivy is told holds characters that can't be seen")).toExist()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
	})

	it("asks for another review if a teammate has since saved a skill in the file", async () => {
		const { layer, board } = world(() => {}, HOST)
		const skill = { name: "report", when: "Writing a report", text: "Be brief." }
		const file = { "kira-bots": 1, bots: [{ ...MAX, skills: [skill.name] }], skills: [skill] }
		const ada = "ada@example.com"
		board.people.invite(ada, person(BEA, 2))
		board.people.join(ada, "Ada", person(ada, 3))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.change(input, { files: [picked(file)] })
			yield* page.expect(said("comes as a draft")).toExist()
			board.skills.make({ id: "local", ...skill }, person(ada, 4), "save")
			const confirm = HtmlLocator.role("button", { name: "Bring in" })
			yield* page.click(confirm)
			yield* page.expect(said("Close this review and choose the file again")).toExist()
			assert.lengthOf(board.hosted.of(BEA), 0)
			yield* page.click(HtmlLocator.role("button", { name: "Cancel" }))
			yield* page.change(input, { files: [picked(file)] })
			yield* page.expect(said("saved here already")).toExist()
			yield* page.click(confirm)
			assert.deepStrictEqual(board.hosted.of(BEA)[0]?.skills, ["local"])
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, TestFiles.layer)), Effect.runPromise)
	})

	it("explains how to make room for skills before offering to bring in the file", async () => {
		const { layer, board } = world(() => {}, HOST)
		const skill = { name: "report", when: "Writing a report", text: "Be brief." }
		for (let i = 0; i < 50; i++) {
			board.skills.bring(
				{ ...skill, id: `skill_${i}`, name: `draft-${i}` },
				{ source: "A ZIP", origin: null, files: [] },
				person(BEA, 3),
				`zip:${i}`,
			)
		}
		const file = { "kira-bots": 1, bots: [{ ...MAX, skills: [skill.name] }], skills: [skill] }
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.change(input, { files: [picked(file)] })
			yield* page.expect(said("Save or put away 1 skill draft first.")).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: "Bring in" })).toBeAbsent()
			assert.lengthOf(board.hosted.of(BEA), 0)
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
