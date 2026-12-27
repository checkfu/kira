import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { afterEach, it, vi } from "vitest"
import { SharedNotes } from "../src/bots/SharedNotes.ts"
import { Skills } from "../src/bots/Skills.ts"
import { BEA, StageMessage, world } from "./world.ts"

const Stage = Html.component({
	name: "BotEditsStage",
	props: Schema.Struct({ skill: Schema.Boolean }),
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		h.props.skill
			? Skills(h, { key: "skills", props: {} })
			: SharedNotes(h, { key: "notes", props: {} }),
})

afterEach(() => vi.unstubAllGlobals())

const button = (name: string | RegExp) => HtmlLocator.role("button", { name })
const note = { path: "rules.md", text: "Read first." }
const report = { name: "report", when: "On request", text: "Read first." }

it.each(["skill", "shared note"])(
	"recovers a %s edit after reload and shows a concurrent change",
	async (kind) => {
		const kept = new Map<string, string>()
		vi.stubGlobal("sessionStorage", {
			getItem: (key: string) => kept.get(key) ?? null,
			setItem: (key: string, value: string) => {
				kept.set(key, value)
			},
			removeItem: (key: string) => {
				kept.delete(key)
			},
		})
		const skill = kind === "skill"
		const { board, layer } = world((made) => {
			made.skills.make({ id: "s1", ...report }, person(BEA, 5), "k1")
			made.sharedNotes.make({ id: "n1", ...note }, person(BEA, 6), "k2")
		})
		const text = HtmlLocator.role("textbox", {
			name: skill ? "Instructions" : "What every bot should know",
		})
		const editing = Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, { skill })
			yield* TestHost.settle
			yield* page.click(button(skill ? `${report.name} ${report.when}` : /^rules\.md/u))
			yield* TestHost.settle
			yield* page.click(button("Change"))
			yield* TestHost.settle
			return page
		})
		const browser = Layer.merge(layer, TestClock.layer())
		await Effect.gen(function* () {
			const page = yield* editing
			yield* page.type(text, "Mine.")
			yield* TestClock.adjust("400 millis")
			yield* TestHost.settle
		}).pipe(Effect.scoped, Effect.provide(browser), Effect.runPromise)
		if (skill) {
			board.skills.save(
				{ id: "s1", was: report, to: { ...report, text: "Theirs." } },
				person(BEA, 7),
				"k3",
			)
		} else {
			board.sharedNotes.save(
				{ id: "n1", was: note, to: { ...note, text: "Theirs." } },
				person(BEA, 7),
				"k3",
			)
		}
		await Effect.gen(function* () {
			const page = yield* editing
			yield* page.expect(text).toHaveValue("Mine.")
			yield* page.expect(button("Keep mine")).toExist()
			yield* page.click(button("Discard"))
			yield* page.click(button("Change"))
			yield* TestHost.settle
			yield* page.expect(text).toHaveValue("Theirs.")
		}).pipe(Effect.scoped, Effect.provide(browser), Effect.runPromise)
	},
)
