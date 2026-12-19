import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { AutomationNewPage } from "../src/AutomationNewPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { pickStep } from "./stepPanel.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The builder's live count of the nodes a draft comes to on the host: said in the footer once it
// nears the most, and the step past the most refused where it would be added.

const BOT = `agent_${"c".repeat(32)}`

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

const ADD = HtmlLocator.role("button", { name: /^Add a step at the end$/u })
const REFUSED =
	"It comes to 32 steps with the ones kira adds, and the agent service takes at most 32."

describe("the builder's node budget", () => {
	it("says N of 32 steps used once the draft is near it, and refuses the step past it with why", async () => {
		const { layer } = world((made) => {
			made.bots.connect(BOT, "Claude", person(BEA, 2))
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheNew, {})
			// the count says nothing while the draft is far from the most, and says what it counts once near
			yield* page.expect(Locator.text("1 of 32 steps used")).toBeAbsent()
			// a draft of 32 nodes: the starter's bot and 31 more, one node each
			for (let added = 0; added < 31; added++) {
				yield* page.click(ADD)
				yield* pickStep(page, "Flow", "Bot")
			}
			yield* page.expect(Locator.text("32 of 32 steps used")).toExist()
			// the 33rd node is refused where it would be added
			yield* page.expect(ADD).toBeDisabled()
			assert.strictEqual(page.root.get(ADD).attrs?.["title"], REFUSED)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	}, 30_000)
})
