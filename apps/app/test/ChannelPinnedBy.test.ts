import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { ThreadPanel } from "../src/ThreadPanel.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// KIR-666. A message pinned to its channel says who pinned it.

const General = Html.component({
	name: "General",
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
								ThreadPanel(h, {
									key: "thread",
									props: { homeType: "channel", home: "c1", archived: false },
								}),
						}),
				}),
		}),
})

describe("a pinned message", () => {
	it("says who pinned it, and an unpinned one says nothing", async () => {
		const { layer } = world((made) => {
			const bea = person(BEA, 2)
			made.people.invite("ada@example.com", bea)
			made.people.join("ada@example.com", "Ada", person("ada@example.com", 2))
			made.channels.create({ id: "c1", title: "general" }, bea, "c1")
			for (const id of ["m1", "m2"]) {
				made.messages.post({ id, homeType: "channel", home: "c1", body: `Words of ${id}` }, bea, id)
			}
			made.pins.set("m1", true, person("ada@example.com", 5), "p1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(General, {})
			yield* page.expect(Locator.text("Pinned by Ada", { exact: true })).toHaveCount(1)
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
	})
})
