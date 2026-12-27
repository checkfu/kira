import { refusal } from "@kira/board/Refused"
import type { Refused } from "@kira/board/Refused"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer, Option, Schema } from "effect"
import { Html } from "effect/ui/html"
import { ToastProvider } from "effect/ui/kit"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { assert, describe, it } from "vitest"
import { IssuesPage } from "../src/IssuesPage.ts"
import { Issues } from "../src/Kira.ts"
import { chosenOf } from "../src/ListAddress.ts"
import { NowProvider } from "../src/Now.ts"
import { LocaleProvider } from "../src/ui/uicontext/components/Locale.ts"
import { KIRA_WORDS } from "../src/words.ts"
import { withOutside } from "./outside.ts"
import { BEA, StageMessage, world } from "./world.ts"

// SEEN 2026-12-19 (KIR-1374): with more issues than one page, Cmd+A selected only the rows loaded so
// far ("100 selected" under "Backlog 200"), so a change meant for every issue reached half.

const MANY = 150

const AllIssues = Html.component({
	name: "AllIssues",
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
									key: "page",
									props: { project: null, list: "all", layout: "list", chosen: chosenOf({}) },
								}),
						}),
				}),
		}),
})

const manyIssues = () =>
	world((board) => {
		for (let n = 1; n <= MANY; n++) {
			board.issues.file({ id: `issue_${n}`, title: `Issue ${n}` }, person(BEA, n + 1), `k${n}`)
		}
	})

/** Hold the first request for page two. A retry reads it as usual. */
const heldPage = () => {
	const { board, layer } = manyIssues()
	const gate = Deferred.makeUnsafe<void, Refused>()
	let held = false
	const slow = Issues.toLayer(
		Effect.succeed(({ filter, order, group }, cursor) =>
			Effect.gen(function* () {
				if (Option.isSome(cursor) && !held) {
					held = true
					yield* Deferred.await(gate)
				}
				return board.issues.list(filter, {
					take: 100,
					...(order === undefined ? {} : { order }),
					...(group === undefined ? {} : { group }),
					...(Option.isSome(cursor) ? { after: cursor.value } : {}),
				})
			}),
		),
	)
	return { board, gate, services: Layer.merge(withOutside(layer), slow) }
}

const selecting = Effect.gen(function* () {
	const page = yield* HtmlPlay.make(AllIssues, {})
	yield* page.press("j", { code: "KeyJ" })
	yield* page.press("a", { code: "KeyA", meta: true })
	yield* page.expect(Locator.text("100 selected, reading the rest…")).toExist()
	return page
})

describe("Cmd+A in a list longer than one page", () => {
	it("selects every issue the list holds, so the actions offer a change to all of them", async () => {
		const { layer } = manyIssues()
		await Effect.gen(function* () {
			const page = yield* HtmlPlay.make(AllIssues, {})
			yield* page.expect(Locator.text(`Issue ${MANY}`)).toExist()
			yield* page.press("j", { code: "KeyJ" })
			yield* page.press("a", { code: "KeyA", meta: true })
			yield* page.expect(Locator.text(`${MANY} selected`)).toExist()
			yield* page.click(HtmlLocator.role("button", { name: "Actions" }))
			yield* page
				.expect(HtmlLocator.role("option", { name: new RegExp(`Archive ${MANY} issues`, "u") }))
				.toExist()
		}).pipe(Effect.scoped, Effect.provide(withOutside(layer)), Effect.runPromise)
	})

	it("waits for every issue before opening a field shortcut", async () => {
		const { board, gate, services } = heldPage()
		await Effect.gen(function* () {
			const page = yield* selecting
			const urgent = HtmlLocator.role("menuitem", { name: /Urgent/u })
			yield* page.press("p", { code: "KeyP" })
			yield* page.expect(urgent).toBeAbsent()
			yield* Deferred.succeed(gate, undefined)
			yield* TestHost.settle
			yield* page.expect(Locator.text(`${MANY} selected`)).toExist()
			yield* page.press("p", { code: "KeyP" })
			yield* page.click(urgent)
			yield* TestHost.settle
			const priorities = board.issues
				.list({}, { take: MANY })
				.entries.map((issue) => issue.priority)
			assert.deepStrictEqual(
				priorities,
				Array.from({ length: MANY }, () => "urgent"),
			)
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("keeps Archive out of the row menu until all issues arrive", async () => {
		const { gate, services } = heldPage()
		await Effect.gen(function* () {
			const page = yield* selecting
			const row = Locator.make("first row", (root) =>
				Locator.elements(root).filter(
					(node) =>
						node.attrs?.["role"] === "row" && Locator.textOf(node).includes(`Issue ${MANY}`),
				),
			)
			const archive = HtmlLocator.role("menuitem", { name: /^Archive$/u })
			const open = { clientX: 40, clientY: 40, button: 2 }
			yield* page.fire(row, "contextmenu", open)
			yield* page.expect(archive).toBeAbsent()
			yield* Deferred.succeed(gate, undefined)
			yield* TestHost.settle
			yield* page.fire(row, "contextmenu", open)
			yield* page.expect(archive).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})

	it("keeps a failed selection incomplete until the next page is retried", async () => {
		const { gate, services } = heldPage()
		await Effect.gen(function* () {
			const page = yield* selecting
			yield* Deferred.fail(gate, refusal("Unavailable"))
			yield* TestHost.settle
			const actions = HtmlLocator.role("button", { name: "Actions" })
			yield* page.expect(Locator.text("Couldn't load the rest of the issues.")).toExist()
			yield* page.expect(actions).toBeAbsent()
			yield* page.click(HtmlLocator.role("button", { name: "Retry" }))
			yield* TestHost.settle
			yield* page.expect(Locator.text(`${MANY} selected`)).toExist()
			yield* page.expect(actions).toExist()
		}).pipe(Effect.scoped, Effect.provide(services), Effect.runPromise)
	})
})
