import type { Definition, Trigger } from "@kira/board/Automations"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { definitionOf, edited, formOf } from "../src/AutomationForm.ts"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { AutomationsOnRecord } from "../src/AutomationsOnRecord.ts"
import { NowProvider } from "../src/Now.ts"
import { recordMore } from "../src/RecordMore.ts"
import { Search } from "../src/Search.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"
import type { Board } from "./boardApp.ts"

// "Run automation…" on a record: those run by hand on its type, and those that watch it.

const BOT = `agent_${"c".repeat(32)}`

const doing = (trigger: Trigger): Definition => ({
	trigger,
	start: "look",
	steps: { look: { kind: "agent", prompt: "Look at it.", next: null } },
	bot: BOT,
	budget: 100,
})

const turnedOn = (made: Board, id: string, title: string, trigger: Trigger) => {
	made.automations.create({ id, title }, person(BEA, 3), `c:${id}`)
	const saved = made.automations.saveDraft(id, 0, doing(trigger), person(BEA, 4), `d:${id}`)
	made.automations.turnOn(id, 1, saved.digest, {}, person(BEA, 5), `o:${id}`)
}

const ready = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p1")
		turnedOn(made, "a1", "Write its brief", { kind: "manual", on: "project" })
		turnedOn(made, "a2", "Split it up", { kind: "manual", on: "issue" })
		turnedOn(made, "a3", "Greet a project", { kind: "event", on: "project" })
	})

/** A record's menu, Search and the dialog, as the shell and a page mount them. */
const ThePage = Html.component({
	name: "ThePage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				ToastProvider(h, {
					props: {},
					view: () =>
						h.div.children(
							recordMore(h, {
								key: "more",
								follow: null,
								groups: [[{ runsOn: { on: "project", record: "p1" } }]],
							}),
							Search(h, {
								key: "search",
								props: { issue: null, record: { on: "project", record: "p1" } },
							}),
							AutomationsOnRecord(h, { key: "automations-on-record" }),
						),
				}),
		}),
})

const TheNew = Html.component({
	name: "TheNew",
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
					view: () => AutomationNewPage(h, { key: "page", props: {} }),
				}),
		}),
})

const dialog = HtmlLocator.role("dialog", { name: "Automations for this project" })

describe("a record's automations", () => {
	it("open from its menu: one is run on it, and those that watch it are links", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.click(HtmlLocator.role("button", { name: "More" }))
			yield* page.click(HtmlLocator.role("menuitem", { name: "Run automation…" }))
			yield* TestHost.settle
			const inside = (name: string) =>
				Locator.inside(dialog, HtmlLocator.role("button", { name: `Run ${name}` }))
			// one for an issue is not offered on a project
			yield* page.expect(inside("Split it up")).toBeAbsent()
			yield* page
				.expect(Locator.inside(dialog, HtmlLocator.role("link", { name: "Greet a project" })))
				.toExist()
			yield* page.click(inside("Write its brief"))
			yield* TestHost.settle
			yield* page.expect(dialog).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.automations.runs("a1").length, 1)
		assert.strictEqual(board.automations.runs("a1")[0]?.forPerson, BEA)
	})

	it("open from Search on its page", async () => {
		const { layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(ThePage, {})
			yield* page.press("k", { meta: true })
			yield* page.type(HtmlLocator.role("searchbox", { name: "Search" }), "run auto")
			yield* page.click(HtmlLocator.role("option", { name: /Run automation/u }))
			yield* TestHost.settle
			yield* page.expect(dialog).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	it("are written in the builder: by hand, on a type of record or on none", () => {
		const start = formOf(doing({ kind: "manual" }))
		assert.isTrue("form" in start)
		if (!("form" in start)) {
			return
		}
		const onIssue = edited(start.form, { _tag: "SetTrigger", field: "runOn", value: "issue" })
		const written = definitionOf(onIssue)
		assert.deepStrictEqual("definition" in written ? written.definition.trigger : written, {
			kind: "manual",
			on: "issue",
		})
		const none = definitionOf(edited(onIssue, { _tag: "SetTrigger", field: "runOn", value: "" }))
		assert.deepStrictEqual("definition" in none ? none.definition.trigger : none, {
			kind: "manual",
		})
	})

	it("are picked in a new automation by what they run on", async () => {
		const { board, layer } = ready()
		const before = new Set(board.automations.list().map(({ id }) => id))
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			yield* page.change(HtmlLocator.label("What it is run on"), "doc")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const made = board.automations.list().find(({ id }) => !before.has(id))
		assert.deepStrictEqual(board.automations.version(made?.id ?? "", 1)?.definition.trigger, {
			kind: "manual",
			on: "doc",
		})
	})
})
