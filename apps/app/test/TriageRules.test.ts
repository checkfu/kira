import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { TriageRules } from "../src/TriageRules.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// Triage's rules from its page: one written, put in order and taken away, and who takes turns.

const BOT = `agent_${"c".repeat(32)}`

const TheRules = Html.component({
	name: "TheRules",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () => TriageRules(h, { key: "rules", props: {} }),
		}),
})

const ready = (bot = true) =>
	world((made) => {
		if (bot) {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		}
		made.labels.create({ id: "l_bug", name: "Bug", color: "red" }, person(BEA, 2), "l1")
	})

const button = (name: string) => HtmlLocator.role("button", { name })
const dialog = HtmlLocator.role("dialog", { name: "Triage rules" })
const CRASH = 'Its title contains "crash": Urgent, Bug, whoever is on triage'
const EVERY = "Every new issue: Low, to Backlog"

describe("Triage's rules", () => {
	it("are written one at a time, put in order, and taken away", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRules, {})
			yield* page.click(button("Rules"))
			yield* page.click(button("Add a rule"))
			yield* page.change(HtmlLocator.label("Field for condition 1"), "title")
			yield* page.change(HtmlLocator.label("How condition 1 compares"), "contains")
			yield* page.click(button("Add rule"))
			yield* page.expect(HtmlLocator.role("alert")).toHaveText("Pick at least one thing to set.")
			yield* page.change(HtmlLocator.label("Priority"), "urgent")
			yield* page.expect(HtmlLocator.role("alert")).toBeAbsent()
			yield* page.click(button("Add rule"))
			yield* page
				.expect(HtmlLocator.role("alert"))
				.toHaveText(
					"What starts it asks about its title and compares it with nothing: write the words, or take the condition out.",
				)
			yield* page.type(HtmlLocator.label("Value for condition 1"), "crash")
			yield* page.change(HtmlLocator.label("Label"), "l_bug")
			yield* page.change(HtmlLocator.label("Assignee"), "on triage")
			yield* page.click(button("Add rule"))
			yield* page.expect(HtmlLocator.role("link", { name: CRASH })).toExist()

			yield* page.click(button("Add a rule"))
			yield* page.click(button("Remove condition 1"))
			yield* page.change(HtmlLocator.label("Priority"), "low")
			yield* page.change(HtmlLocator.label("Status"), "backlog")
			yield* page.click(button("Add rule"))
			yield* page.click(button(`Move up: ${EVERY}`))
			yield* page.change(HtmlLocator.label(`After ${EVERY}`), "continue")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.deepStrictEqual(
			board.triage.shown(10).rules.map(({ title, after, on }) => [title, after, on]),
			[
				[EVERY, "continue", true],
				[CRASH, "stop", true],
			],
		)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRules, {})
			yield* page.click(button("Rules"))
			yield* page.click(button(`Remove: ${EVERY}`))
			yield* page.expect(HtmlLocator.role("link", { name: EVERY })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.lengthOf(board.triage.shown(10).rules, 1)
	})

	// SEEN 2026-12-19 (KIR-1348): a rule is tried on a new issue in Triage, so one asking its status or
	// whether it is archived never differs: such a rule fired on every issue or on none
	it("do not offer to ask what never varies for a new issue", async () => {
		const { layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRules, {})
			yield* page.click(button("Rules"))
			yield* page.click(button("Add a rule"))
			const field = HtmlLocator.label("Field for condition 1")
			for (const asked of ["its title", "its priority"]) {
				yield* page
					.expect(Locator.inside(field, HtmlLocator.role("option", { name: asked })))
					.toExist()
			}
			for (const never of ["its status", "whether it is archived"]) {
				yield* page
					.expect(Locator.inside(field, HtmlLocator.role("option", { name: never })))
					.toBeAbsent()
			}
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("say who is on triage this week, from those who take turns", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRules, {})
			yield* page.click(button("Rules"))
			yield* page
				.expect(Locator.inside(dialog, HtmlLocator.role("heading", { name: /nobody/u })))
				.toExist()
			yield* page.click(HtmlLocator.role("checkbox"))
			yield* page
				.expect(Locator.inside(dialog, HtmlLocator.role("heading", { name: /nobody/u })))
				.toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.strictEqual(board.triage.onTriage(Date.now()), BEA)
	})

	it("offer a week on triage to those who have signed in, not to one only invited", async () => {
		const { layer } = world((made) => {
			made.people.join(BEA, "Bea", person(BEA, 1))
			made.people.invite("cy@example.com", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRules, {})
			yield* page.click(button("Rules"))
			yield* page.expect(HtmlLocator.role("checkbox", { name: "Bea" })).toExist()
			yield* page.expect(HtmlLocator.role("checkbox", { name: "cy@example.com" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("need a bot to carry them out, and say so", async () => {
		const { layer } = ready(false)
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheRules, {})
			yield* page.click(button("Rules"))
			yield* page.click(button("Add a rule"))
			yield* page.expect(HtmlLocator.role("link", { name: "Add a bot" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
