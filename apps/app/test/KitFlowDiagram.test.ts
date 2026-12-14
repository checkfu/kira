import { Effect, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { FlowDiagram } from "../src/ui/uicontext/components/FlowDiagram.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"

// The kit's flow diagram, vendored: a trigger and two actions are drawn as a column of steps, and
// a click on a step asks its host to open that step.

const Asked = UiSchema.TaggedEnum({ Selected: { step: Schema.String } })

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({ selected: Schema.String }),
	message: Asked,
}).make({
	init: () => ({ selected: "none" }),
	update: ($, message) =>
		Asked.match(message, { Selected: ({ step }) => $.evolve({ selected: () => step }) }),
	view: (h, model) =>
		LocaleProvider(h, {
			props: { locale: "en" },
			view: () =>
				h.div.children(
					FlowDiagram(h, {
						props: {
							id: "auto_1",
							label: "Triage new issues",
							steps: [
								{
									id: "s_trigger",
									kind: "trigger",
									number: "1",
									title: "Issue created",
									status: "ready",
								},
								{
									id: "s_label",
									kind: "action",
									number: "2",
									title: "Add a label",
									status: "ready",
								},
								{
									id: "s_assign",
									kind: "action",
									number: "3",
									title: "Assign to a bot",
									status: "attention",
								},
							],
							selected: null,
							can: ["add", "move", "remove", "duplicate", "disable"],
						},
						onEmit: (event) =>
							event._tag === "RequestedSelect" ? Asked.Selected({ step: event.step }) : undefined,
					}),
					h.p.children(`selected: ${model.selected}`),
				),
		}),
})

describe("the kit's flow diagram", () => {
	it("draws the trigger and each step's title, and asks to open a clicked step", async () => {
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.expect(Locator.text("Issue created")).toExist()
			yield* page.expect(Locator.text("Add a label")).toExist()
			yield* page.expect(Locator.text("Assign to a bot")).toExist()
			yield* page.click(HtmlLocator.role("button", { name: /^2\. .*, Add a label/u }))
			yield* TestHost.settle
			yield* page.expect(Locator.text("selected: s_label")).toExist()
		}).pipe(Effect.scoped, Effect.provide(TestHost.layer()), Effect.runPromise)
	})
})
