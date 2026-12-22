import { Trigger } from "@kira/board/Automations"
import { eventNamed } from "@kira/board/AutomationEvents"
import { person } from "@kira/board/Values"
import { Effect, Option, Schema } from "effect"
import { Locator } from "effect/ui/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { assert, describe, it } from "vitest"
import {
	automateHref,
	changeOf,
	inProject,
	newAutomationProps,
	postedIn,
	rowIn,
	triggerFrom,
	withLabel,
} from "../src/AutomateLink.ts"
import { formOf, STARTER } from "../src/AutomationForm.ts"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// "Automate…" on a record opens a new automation that already says what starts it.

const BOT = `agent_${"c".repeat(32)}`

/** What each record's "Automate…" begins from. */
const TRIGGERS: ReadonlyArray<readonly [of: string, trigger: Trigger]> = [
	["a project", inProject("p1")],
	["a label", withLabel("lbl_bug")],
	["a channel", postedIn("chn_1")],
	["a table", rowIn("t1")],
	["a doc", changeOf("doc", "d1")],
	["a design", changeOf("design", "g1")],
	["a whiteboard", changeOf("whiteboard", "w1")],
]

/** The trigger in the address "Automate…" goes to, as the page reads it. */
const searchOf = (href: string) => ({
	trigger: new URL(href, "https://kira.test").searchParams.get("trigger") ?? undefined,
})

const TheNew = Html.component({
	name: "TheNew",
	props: Schema.Struct({ trigger: Trigger }),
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
						AutomationNewPage(h, {
							key: "page",
							props: newAutomationProps(searchOf(automateHref(h.props.trigger))),
						}),
				}),
		}),
})

const ready = () =>
	world((made) => {
		made.bots.connect(BOT, "Claude", person(BEA, 2))
		made.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "p1")
		made.channels.create({ id: "chn_1", title: "launch" }, person(BEA, 2), "c1")
		made.labels.create({ id: "lbl_bug", name: "Bug" }, person(BEA, 2), "l1")
	})

describe("Automate on a record", () => {
	it("carries its trigger in the address, which reads back as it was", () => {
		for (const [of, trigger] of TRIGGERS) {
			const read = triggerFrom(searchOf(automateHref(trigger)).trigger)
			assert.deepStrictEqual(Option.getOrUndefined(read), trigger, of)
		}
		assert.deepStrictEqual(newAutomationProps({ trigger: "{not json" }), {})
	})

	it("begins from a trigger the builder shows and the board takes", () => {
		const { board } = ready()
		for (const [of, trigger] of TRIGGERS) {
			const definition = {
				...STARTER(BOT),
				trigger,
				steps: {
					ask_a_bot: { kind: "agent" as const, prompt: "Summarize the issue.", next: null },
				},
			}
			assert.isTrue("form" in formOf(definition), of)
			const id = `auto_${of.replaceAll(" ", "_")}`
			board.automations.create({ id, title: of }, person(BEA, 3), `c:${id}`)
			const saved = board.automations.saveDraft(id, 0, definition, person(BEA, 4), `d:${id}`)
			assert.deepStrictEqual(saved.problems, [], of)
		}
	})

	it("from a project, saves one that starts there and is listed with it", async () => {
		const { board, layer } = ready()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, { trigger: inProject("p1") })
			yield* page.type(HtmlLocator.label("Name"), "Sort new issues")
			yield* page.click(HtmlLocator.role("button", { name: "Save draft" }))
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		const [made] = board.automations.list()
		assert.strictEqual(made?.project, "p1")
		assert.deepStrictEqual(
			board.automations.version(made?.id ?? "", 1)?.definition.trigger,
			inProject("p1"),
		)
	})

	// SEEN: the ready ones came first and what it filled in was below them, off the screen; a table
	// was named beside the event and again under "Only if"
	it("shows what it filled in before the ready ones, and names the record once", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.projects.create({ id: "p1", title: "launch" }, person(BEA, 2), "p1")
			made.channels.create({ id: "chn_1", title: "launch" }, person(BEA, 2), "c1")
			made.labels.create({ id: "lbl_bug", name: "launch" }, person(BEA, 2), "l1")
			made.tables.create({ id: "t1", title: "launch" }, person(BEA, 2), "t1")
			made.docs.create({ id: "d1", title: "launch" }, person(BEA, 2), "d1")
		})
		for (const [of, trigger] of TRIGGERS.slice(0, 5)) {
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheNew, { trigger })
				// the record is said once: on the menu that picked it (a button says what it holds), or as the
				// option a condition picked
				const picked = [
					...page.root.all(Locator.tag("button")),
					...page.root.all(Locator.and(Locator.tag("option"), Locator.attr("selected"))),
				].filter((each) => /\blaunch$/u.test(Locator.textOf(each)))
				assert.lengthOf(picked, 1, of)
			}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		}
	})

	// SEEN: it said "its id" beside the doc's raw id
	it("from a doc, says which doc by its name", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.docs.create({ id: "d1", title: "Launch plan" }, person(BEA, 2), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, { trigger: changeOf("doc", "d1") })
			yield* page.expect(HtmlLocator.role("option", { name: "Launch plan" })).toExist()
			yield* page.expect(HtmlLocator.role("option", { name: "its name" })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})

	// SEEN 2026-12-19 (KIR-1182): from a doc the event read "When something changes in kira", no event picked
	it("from a doc, a design or a whiteboard, names its event as picking it by hand does", async () => {
		for (const [on, id, words] of [
			["doc", "d1", "A doc changes"],
			["design", "g1", "A design changes"],
			["whiteboard", "w1", "A whiteboard changes"],
		] as const) {
			const trigger = changeOf(on, id)
			assert.strictEqual(
				eventNamed(trigger.on, trigger.when, trigger.conditions ?? [])?.event.words,
				words,
				on,
			)
		}
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
			made.docs.create({ id: "d1", title: "Launch plan" }, person(BEA, 2), "d1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, { trigger: changeOf("doc", "d1") })
			yield* page.expect(HtmlLocator.role("option", { name: "Launch plan" })).toExist()
			yield* page.expect(HtmlLocator.role("button", { name: /A doc changes/u })).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
