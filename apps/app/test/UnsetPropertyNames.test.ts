import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { NewIssueKey } from "../src/NewIssueKey.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { StageMessage, world } from "./world.ts"

// SEEN by a tester: a screen reader heard the New issue form's unset properties as "Priority:
// Priority" and "Assignee: Assign". An unset property is heard by the words it shows (voice control
// says what it sees), and what is missing where those are only the field's name.

const Stage = Html.component({
	name: "Stage",
	model: Schema.Struct({}),
	message: StageMessage,
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) =>
		LocaleProvider(h, {
			props: { locale: "en", labels: KIRA_WORDS },
			view: () =>
				Toaster(h, { children: [NewIssueKey(h, { key: "new", props: { project: null } })] }),
		}),
})

describe("the New issue form's unset properties", () => {
	it("are heard by the words they show, and what is missing", async () => {
		const { layer } = world()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(Stage, {})
			yield* page.press("c")
			yield* TestHost.settle
			for (const name of ["Priority: No priority", "Assign", "Add label", "Project: No project"]) {
				yield* page.expect(HtmlLocator.role("button", { name })).toExist()
			}
			yield* page.expect(HtmlLocator.role("button", { name: "Priority: Priority" })).toBeAbsent()
			yield* page.expect(HtmlLocator.role("button", { name: "Assignee: Assign" })).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
