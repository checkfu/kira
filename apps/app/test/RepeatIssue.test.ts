import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { definitionOf, formOf } from "../src/AutomationForm.ts"
import { IssuePage } from "../src/IssuePage.ts"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { NowProvider } from "../src/Now.ts"
import { RepeatDialog } from "../src/RepeatDialog.ts"
import { everyWeek, MONTH_DAYS, repeatOf, repeatsWords } from "../src/RepeatForm.ts"
import type { Every } from "../src/RepeatForm.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// "Repeat…" on an issue and in New issue: a dialog that makes its automation, and the issue's page
// saying how often, with a link to it.

const BOT = `agent_${"c".repeat(32)}`

const stage = (number: number | null) =>
	Html.component({
		name: "TheStage",
		model: Schema.Struct({}),
		message: StageMessage,
	}).make({
		init: () => ({}),
		update: ($) => $.model,
		view: (h) =>
			LocaleProvider(h, {
				props: { locale: "en", labels: KIRA_WORDS },
				view: () =>
					NowProvider(h, {
						key: "now",
						view: () =>
							Toaster(h, {
								children: [
									number === null
										? NewIssueKey(h, {
												key: "new",
												props: { project: null },
											})
										: IssuePage(h, { key: "page", props: { number } }),
									RepeatDialog(h, { key: "repeat" }),
								],
							}),
					}),
			}),
	})

const ready = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.issues.file({ id: "i1", title: "Water the plants" }, person(BEA, 3), "i1")
	})

const dialog = HtmlLocator.role("dialog", { name: "Repeat this issue" })
const inDialog = (label: string) => Locator.inside(dialog, HtmlLocator.label(label))
const repeat = Locator.inside(dialog, HtmlLocator.role("button", { name: "Repeat" }))

describe("an issue set to repeat", () => {
	it("from its menu: every other Friday, due the day after, and its page says so", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(1), {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Repeat…" }))
			yield* TestHost.settle
			yield* page.type(inDialog("Every"), "2")
			yield* page.change(inDialog("On"), "5")
			yield* page.change(inDialog("Due"), "1")
			yield* page.click(repeat)
			yield* TestHost.settle
			yield* page.expect(dialog).toBeAbsent()
			yield* page.expect(HtmlLocator.role("link", { name: "Repeats every 2 weeks" })).toExist()
			// it repeats: how is changed on its automation's page
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.expect(HtmlLocator.role("menuitem", { name: "Repeat…" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const made = board.repeats.of("i1")
		assert.isTrue(made?.on)
		assert.strictEqual(made?.apart, 14)
		const [step] = Object.values(
			board.automations.version(made?.automation ?? "", 1)?.definition.steps ?? {},
		)
		// and opens in the builder as it is, each part of it kept by a save
		const definition = board.automations.version(made?.automation ?? "", 1)?.definition
		const shown = definition === undefined ? undefined : formOf(definition)
		assert.deepStrictEqual(
			shown !== undefined && "form" in shown ? definitionOf(shown.form) : shown,
			definition === undefined ? undefined : { definition },
		)
		assert.deepStrictEqual(step?.kind === "act" ? step.input : undefined, {
			title: "Water the plants",
			status: "todo",
			priority: "none",
			dueIn: 1,
			again: { whileOpen: "skip", apart: 14, outside: [] },
		})
	})

	it("says what is missing, and makes nothing", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(1), {})
			yield* TestHost.settle
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Repeat…" }))
			yield* TestHost.settle
			yield* page.type(inDialog("Every"), "soon")
			yield* page.click(repeat)
			yield* TestHost.settle
			yield* page
				.expect(Locator.inside(dialog, HtmlLocator.role("alert")))
				.toHaveText("Say how often: 1 to 52 weeks.")
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		assert.isNull(board.repeats.of("i1"))
	})

	it("from New issue: once it is filed, how it repeats is asked", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(stage(null), {})
			yield* page.press("c")
			yield* page.type(HtmlLocator.label("Issue title"), "Send the invoice")
			yield* page.click(HtmlLocator.role("switch", { name: "Repeat…" }))
			yield* page.click(HtmlLocator.role("button", { name: "Create issue" }))
			yield* TestHost.settle
			yield* page.change(inDialog("Create it again"), "done")
			yield* page.click(repeat)
			yield* TestHost.settle
			yield* page.expect(dialog).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
		const filed = board.issues.byNumber(2)
		assert.strictEqual(board.repeats.of(filed?.id ?? "")?.trigger.kind, "event")
	})
})

const scheduled = (change: Partial<Every>) => {
	const when = { ...everyWeek(new Date(2026, 11, 31)), ...change }
	const asked = repeatOf({ when, dueIn: null, bot: null }, "UTC")
	const made = "repeat" in asked ? asked.repeat.when : undefined
	return made?._tag === "Scheduled"
		? {
				cron: made.cron,
				apart: made.apart,
				words: repeatsWords({ kind: "schedule", ...made }, made.apart),
			}
		: undefined
}
const every = (change: Partial<Every>) => {
	const slot = scheduled(change)
	return [slot?.cron, slot?.apart, slot?.words]
}

describe("how often an issue repeats", () => {
	it("is a slot of the cron line, with those that come too soon left out, and reads back", () => {
		assert.deepStrictEqual(every({}), ["0 9 * * 4", null, "Repeats weekly"])
		assert.deepStrictEqual(every({ unit: "days" }), ["0 9 * * *", null, "Repeats daily"])
		assert.deepStrictEqual(every({ unit: "days", count: "10" }), [
			"0 9 * * *",
			10,
			"Repeats every 10 days",
		])
		// the 31st is the last day of a month without one
		assert.deepStrictEqual(every({ unit: "months" }), ["0 9 31L * *", null, "Repeats monthly"])
		assert.deepStrictEqual(every({ unit: "months", day: 28 }), [
			"0 9 28 * *",
			null,
			"Repeats monthly",
		])
		assert.deepStrictEqual(MONTH_DAYS.slice(27, 29), [
			["28", "28"],
			["29", "29, or the last day"],
		])
		for (const count of [2, 3, 6, 11, 12]) {
			const slot = scheduled({ unit: "months", count: String(count) })
			assert.strictEqual(slot?.words, `Repeats every ${count} months`)
			// long enough to leave out the month before, short enough to keep the right one
			assert.isAbove(slot?.apart ?? 0, (count - 1) * 31 + 1)
			assert.isBelow(slot?.apart ?? 0, count * 30)
		}
	})

	it("says what its automation's page was changed to", () => {
		assert.strictEqual(
			repeatsWords({ kind: "schedule", cron: "0 9 * * 1-5", timezone: "UTC" }, null),
			"Repeats every weekday at 9:00",
		)
	})
})
