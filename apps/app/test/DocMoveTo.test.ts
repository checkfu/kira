import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Html } from "effect/ui/html"
import { Toaster } from "../src/ui/uicontext/components/Toast.ts"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { DocPage } from "../src/DocPage.ts"
import { LiveIssues } from "../src/LiveIssues.ts"
import { LookingProvider } from "../src/Looking.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { BEA, beaIsMember, StageMessage, world } from "./world.ts"

// Move to… on a doc's own page, on a real board in memory: the docs it can go under are offered
// where its "…" was, and the page says where it went.

/** The doc's page as the shell draws it. */
const TheDoc = Html.component({
	name: "TheDoc",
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
						Toaster(h, {
							children: [
								LiveIssues(h, { key: "live" }),
								LookingProvider(h, {
									key: "looking",
									view: () =>
										DocPage(h, { key: "page", props: { id: "doc_a", site: "https://kira.test" } }),
								}),
							],
						}),
				}),
		}),
})

const more = HtmlLocator.role("button", { name: "More" })
const item = (name: string) => HtmlLocator.role("menuitem", { name })
/** A doc in the list: when it last changed follows its title. */
const listed = (name: RegExp) => HtmlLocator.role("menuitem", { name })

const seeded = () =>
	world((made) => {
		made.docs.create({ id: "top", title: "Handbook" }, person(BEA, 1), "k1")
		made.docs.create({ id: "doc_a", title: "Plan", text: "First." }, person(BEA, 2), "k2")
		made.docs.create({ id: "in", title: "Dates", home: "doc:doc_a" }, person(BEA, 3), "k3")
	})

describe("Move to… on a doc's page", () => {
	for (const reason of ["demotion", "archive"] as const) {
		it(`dismisses open destinations after a remote ${reason}`, async () => {
			const { board, layer, pulse } = seeded()
			beaIsMember(board)
			const lock = (locked: boolean) =>
				Effect.gen(function* () {
					const by = person("ada@example.com", locked ? 4 : 5)
					if (reason === "demotion") {
						board.people.setRole(BEA, locked ? "viewer" : "member", by)
					} else {
						board.docs.edit(
							"doc_a",
							"archived",
							!locked,
							locked,
							by,
							locked ? "archive" : "restore",
						)
					}
					yield* pulse
					yield* TestHost.settle
					yield* TestClock.adjust("2 seconds")
					yield* TestHost.settle
				})
			await Effect.gen(function* () {
				const page = yield* HtmlPlay.make(TheDoc, {})
				const destination = listed(/^Handbook/u)
				yield* page.click(more)
				yield* page.click(item("Move to…"))
				yield* page.expect(destination).toExist()
				yield* lock(true)
				yield* page.expect(HtmlLocator.label("Title")).toHaveAttribute("readonly", "")
				yield* page.expect(destination).toBeAbsent()
				yield* lock(false)
				yield* page.expect(destination).toBeAbsent()
				assert.strictEqual(board.docs.get("doc_a")?.home, null)
				yield* page.click(more)
				yield* page.click(item("Move to…"))
				yield* page.click(destination)
				assert.strictEqual(board.docs.get("doc_a")?.home, "doc:top")
			}).pipe(
				Effect.scoped,
				Effect.provide(Layer.merge(layer, TestClock.layer())),
				Effect.runPromise,
			)
		})
	}

	it("puts it under the doc picked and says so; not under itself or what is in it", async () => {
		const { board, layer } = seeded()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(TheDoc, {})
			yield* page.click(more)
			yield* page.click(item("Move to…"))
			yield* page.expect(listed(/^Dates/u)).toBeAbsent()
			yield* page.expect(listed(/^Plan/u)).toBeAbsent()
			yield* page.click(listed(/^Handbook/u))
			yield* page.expect(Locator.text("Moved Plan into Handbook")).toExist()
			// its menu is back
			yield* page.click(more)
			yield* page.expect(item("Duplicate")).toExist()
		}).pipe(Effect.scoped, Effect.provide(layer), Effect.runPromise)
		assert.strictEqual(board.docs.get("doc_a")?.home, "doc:top")
	})
})
