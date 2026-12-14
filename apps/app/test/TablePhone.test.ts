import * as stylex from "@stylexjs/stylex"
import { person } from "@kira/board/Values"
import { Effect, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { describe, it } from "vitest"
import { NowProvider } from "../src/Now.ts"
import { TablePage } from "../src/TablePage.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { sx } from "../src/ui/uicontext/components/Sx.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN at a phone's width: a table's page kept the wide gutter, 56px each side, and the grid had
// 278 of 390px. Its narrow gutter answers the page's own width, so the page must say it is the
// container named "page", as an issue's and a doc's page do. StyleX writes one class per
// declaration, so the same declaration written here is the same class there.

const expected = stylex.create({
	contained: { containerType: "inline-size", containerName: "page" },
})

/** Table t1's page as the shell draws it. */
const TheTable = Html.component({
	name: "TheTable",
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
								TablePage(h, {
									key: "page",
									props: { id: "t1", layout: null, site: "https://kira.test" },
								}),
						}),
				}),
		}),
})

/** The parts carrying the "page" container's classes. */
const pageContainer = Locator.make("the page container", (root) =>
	Locator.all(root, Locator.tag("div")).filter((node) => {
		const has = new Set(String(node.attrs?.["class"] ?? "").split(/\s+/u))
		return String(sx(expected.contained).class ?? "")
			.split(/\s+/u)
			.every((one) => has.has(one))
	}),
)

describe("a table's page at a phone's width", () => {
	it("is the page container, so its gutter narrows with the page", async () => {
		const { layer } = world((made) => {
			made.tables.create({ id: "t1", title: "Launch tasks" }, person(BEA, 2), "k-t1")
		})
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheTable, {})
			yield* TestHost.settle
			yield* page.expect(pageContainer).toHaveCount(1)
			yield* page
				.expect(Locator.inside(pageContainer, HtmlLocator.role("textbox", { name: "Title" })))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})
})
