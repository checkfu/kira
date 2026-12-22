import type { Definition } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { STEP_WORDS } from "@kira/board/AutomationOrder"
import { STEP_UI } from "../src/AutomationFormShape.ts"
import { versionDiffers } from "../src/AutomationVersionDiff.ts"
import { capitalized } from "../src/ScheduleWords.ts"
import { AutomationVersionPage } from "../src/AutomationVersionPage.ts"
import { NowProvider } from "../src/Now.ts"
import { BEA, StageMessage, world } from "./world.ts"

// An earlier version read on its own page, compared with another, and brought back as a draft.

const BOT = `agent_${"c".repeat(32)}`

const first: Definition = {
	trigger: { kind: "manual" },
	start: "summarize",
	steps: {
		summarize: { kind: "agent", prompt: "Summarize yesterday's issues.", next: "post" },
		post: {
			kind: "web",
			method: "POST",
			url: "https://example.com/in",
			headers: { "X-Api-Key": "Bearer {{trigger.body.token}}", "X-Team": "red" },
			next: null,
		},
	},
	bot: BOT,
	budget: 200,
}
const second: Definition = {
	...first,
	steps: {
		summarize: { kind: "agent", prompt: "Summarize last week's issues.", next: "rest" },
		rest: { kind: "wait", seconds: 60, next: null },
	},
	budget: 500,
}
const words = {
	trigger: (trigger: Definition["trigger"]) => trigger.kind,
	bot: (bot: string) => bot,
	money: (cents: number) => `${cents}c`,
}

describe("what is different between two versions", () => {
	it("says each step added, removed or changed, and what is not a step", () => {
		const found = versionDiffers(first, second, words)
		assert.deepStrictEqual(found.about, [{ label: "Budget a run", was: "200c", now: "500c" }])
		assert.deepStrictEqual(
			found.steps.map((step) => [step.name, step.how]),
			[
				["summarize", "changed"],
				["rest", "added"],
				["post", "removed"],
			],
		)
		assert.deepStrictEqual(found.steps[0]?.fields, [
			{
				label: "What it asks",
				was: "Summarize yesterday's issues.",
				now: "Summarize last week's issues.",
			},
			{ label: "Then", was: "Step 2, Post", now: "Step 2, Rest" },
		])
	})

	it("finds nothing in the same version, whatever order it was written in", () => {
		const { post, summarize } = first.steps
		assert.isDefined(post)
		assert.isDefined(summarize)
		const again: Definition = { ...first, steps: { post, summarize } }
		assert.deepStrictEqual(versionDiffers(first, again, words), { about: [], steps: [] })
	})

	it("says a credential changed and never what it holds", () => {
		const { post } = first.steps
		assert(post?.kind === "web")
		const other: Definition = {
			...first,
			steps: {
				...first.steps,
				post: {
					...post,
					headers: { "X-Api-Key": "Bearer {{trigger.body.key}}", "X-Team": "red" },
				},
			},
		}
		const [step] = versionDiffers(first, other, words).steps
		assert.deepStrictEqual(
			step?.fields.map((field) => field.label),
			["Headers"],
		)
		assert.notInclude(JSON.stringify(step), "Bearer")
		assert.include(step?.fields[0]?.now ?? "", "red")
	})
})

const TheVersion = Html.component({
	name: "TheVersion",
	props: Schema.Struct({ number: Schema.String, other: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		NowProvider(h, {
			key: "now",
			view: () => AutomationVersionPage(h, { key: "version", props: { id: "a1", ...h.props } }),
		}),
})

/** One automation with both versions, the first of them on. */
const two = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.automations.create({ id: "a1", title: "Morning summary" }, person(BEA, 3), "a1")
		const saved = made.automations.saveDraft("a1", 0, first, person(BEA, 4), "d1")
		made.automations.turnOn("a1", 1, saved.digest, {}, person(BEA, 5), "on")
		made.automations.saveDraft("a1", 1, second, person(BEA, 6), "d2")
	})

describe("a version's page", () => {
	it("draws the version as it was, says what is different, and saves it as the next draft", async () => {
		const { layer, board } = two()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheVersion, { number: "1", other: "2" })
			const steps = HtmlLocator.role("list", { name: "Steps" })
			yield* page.expect(Locator.inside(steps, HtmlLocator.role("listitem"))).toHaveCount(2)
			yield* page.expect(Locator.text("On: this is the version that runs.")).toExist()
			yield* page
				.expect(HtmlLocator.role("list", { name: "Changes from version 1 to version 2" }))
				.toExist()
			yield* page.expect(Locator.text("Removed: step 2, Post")).toExist()
			yield* page
				.expect(HtmlLocator.role("group", { name: "What it asks, version 2" }))
				.toHaveText("Version 2Summarize last week's issues.")
			yield* page
				.expect(HtmlLocator.role("group", { name: "What it asks, version 1" }))
				.toHaveText("Version 1Summarize yesterday's issues.")

			yield* page.click(HtmlLocator.role("button", { name: "Restore as a new draft" }))
			const [newest] = board.automations.versions("a1")
			assert.strictEqual(newest?.number, 3)
			assert.deepStrictEqual(newest?.definition, first)
			// the one that was on still is: a restore turns nothing on
			const automation = board.automations.get("a1")
			assert.deepStrictEqual([automation?.on, automation?.live, automation?.latest], [true, 1, 3])
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("offers no restore of the newest, and says when there is no such version", async () => {
		const { layer } = two()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheVersion, { number: "2", other: null })
			yield* page.expect(HtmlLocator.role("heading", { name: "Version 2" })).toExist()
			yield* page
				.expect(HtmlLocator.role("button", { name: "Restore as a new draft" }))
				.toBeAbsent()
			const none = yield* HtmlPlay.make(TheVersion, { number: "9", other: null })
			yield* none.expect(Locator.text("No version like that")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})

// KIR-1023: a step kind has one name, as the editor's picker says it, and kira stays lower case
describe("a step kind's name", () => {
	it("reads on the version page as the editor names it", () => {
		for (const kind of ["act", "web", "code", "wait"] as const) {
			assert.strictEqual(capitalized(STEP_WORDS[kind]), STEP_UI[kind].label)
		}
	})
})
