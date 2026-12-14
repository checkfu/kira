import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationsPage } from "../src/AutomationsPage.ts"
import { DashboardsPage } from "../src/DashboardsPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { StageMessage, world } from "./world.ts"

// SEEN in a look across the apps: "New x" in a page's header is a quiet button with a plus
// everywhere but Dashboards, where it was outlined with no plus. It is drawn as the others are.

/** A list page as the shell draws it. */
const AList = Html.component({
	name: "AList",
	props: Schema.Struct({ which: Schema.Literals(["automations", "dashboards"]) }),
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
						ToastProvider(h, {
							props: {},
							view: () =>
								h.props.which === "automations"
									? AutomationsPage(h, { key: "automations", props: {} })
									: DashboardsPage(h, { key: "dashboards", props: {} }),
						}),
				}),
		}),
})

/** The page's one button named `name`, as drawn. */
const buttonOn = (which: "automations" | "dashboards", name: string) => {
	let found: ReadonlyArray<Locator.Node> = []
	return Effect.gen(function* () {
		const page = yield* HtmlPlay.make(AList, { which })
		yield* page
			.expect(
				Locator.make(name, (root) => {
					const all = Locator.all(root, HtmlLocator.role("button", { name }))
					found = all
					return all
				}),
			)
			.toHaveCount(1)
	}).pipe(Effect.scoped, Effect.provide(withOutside(world().layer)), Effect.runPromise, (done) =>
		done.then(() => found[0]),
	)
}

const classOf = (node: Locator.Node | undefined) => String(node?.attrs?.["class"] ?? "")
const hasPlus = (node: Locator.Node | undefined) =>
	node !== undefined && Locator.elements(node).some((each) => each.tag === "svg")

describe("New dashboard in the Dashboards header", () => {
	it("is drawn as every page's New x is: the same quiet button, with its plus", async () => {
		const theirs = await buttonOn("automations", "New automation")
		const ours = await buttonOn("dashboards", "New dashboard")
		assert.isTrue(hasPlus(theirs))
		assert.isTrue(hasPlus(ours))
		assert.notStrictEqual(classOf(theirs), "")
		assert.strictEqual(classOf(ours), classOf(theirs))
	})
})
