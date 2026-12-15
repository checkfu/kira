import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { ToastProvider } from "effect/ui/kit"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, StageMessage, world } from "./world.ts"

// The time an SLA leaves an issue moves by itself on a list and a board left open.

const HOUR = 60 * 60_000

const Open = Html.component({
	name: "Open",
	props: Schema.Struct({ layout: Schema.Literals(["list", "board"]) }),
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
								IssuesPage(h, {
									key: "issues",
									props: { project: null, list: "all", layout: h.props.layout },
								}),
						}),
				}),
		}),
})

describe("the time an SLA leaves", () => {
	for (const layout of ["list", "board"] as const) {
		it(`moves by itself on an open ${layout}`, async () => {
			const { layer } = world((made) => {
				made.slas.keep(
					{ id: "s", project: null, conditions: [], to: "done", hours: 4 },
					person(BEA, 1),
					"s",
				)
				made.issues.file({ id: "i1", title: "Down", status: "todo" }, person(BEA, 2), "i1")
			})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(Open, { layout })
				yield* TestHost.settle
				yield* page.expect(Locator.text("4h left")).toExist()
				yield* TestClock.adjust(2 * HOUR)
				yield* TestHost.settle
				yield* page.expect(Locator.text("2h left")).toExist()
				yield* TestClock.adjust(3 * HOUR)
				yield* TestHost.settle
				yield* page.expect(Locator.text("60m late")).toBeAbsent()
				yield* page.expect(Locator.text("1h late")).toExist()
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		})
	}
})
