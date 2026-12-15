import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { Router } from "effect/ui"
import { HtmlLocator } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { makeBoard } from "@kira/board/Board"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { noWalk, walkFrom, walkPlace } from "../src/issue/Walk.ts"
import { AppRoute, issueRoute } from "../src/routes.ts"
import { appLayer, opened, standInBrowser } from "./boardApp.ts"
import { BEA } from "./world.ts"

// An issue opened from a list says where it stands in it ("2 / 3") and goes on to the next and the
// one before, by its buttons and by J and K. Opened any other way it says nothing.

/** This tab's session storage, as a browser keeps it over a reload. */
const kept = new Map<string, string>()

beforeEach(() => {
	standInBrowser()
	kept.clear()
	vi.stubGlobal("sessionStorage", {
		getItem: (key: string) => kept.get(key) ?? null,
		setItem: (key: string, value: string) => {
			kept.set(key, value)
		},
		removeItem: (key: string) => {
			kept.delete(key)
		},
	})
})
afterEach(() => {
	vi.unstubAllGlobals()
})

/** Three in Todo, read newest first: Third, Second, First. */
const three = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	for (const [at, title] of ["First", "Second", "Third"].entries()) {
		board.issues.file({ id: `i${at}`, title, status: "todo" }, person(BEA, at + 2), `k${at}`)
	}
	return board
}

const place = (words: string) => Locator.text(words, { exact: false })
const steps = HtmlLocator.role("group", { name: "Place in the list" })
const next = HtmlLocator.role("button", { name: "Next issue" })
const previous = HtmlLocator.role("button", { name: "Previous issue" })
const at = Effect.map(Router.currentRoute(AppRoute), (route) =>
	route._tag === "Issue" ? route.params.key : route._tag,
)

/** Goes where the link just pressed goes, as the browser does with it: a scene's press follows none. */
const followed = (number: number, title: string) =>
	Effect.gen(function* () {
		const router = yield* Router.Router
		yield* router.push(issueRoute("KIR", { number, title }))
		yield* TestHost.settle
	})

/** Whether an issue opened at this address has the steps to the next and the one before. */
const shows = (url: string, there: boolean) =>
	Effect.gen(function* () {
		const page = yield* opened
		yield* page.expect(HtmlLocator.label("Title")).toExist()
		yield* there ? page.expect(steps).toExist() : page.expect(steps).toBeAbsent()
	}).pipe(Effect.scoped, Effect.provide(Layer.fresh(appLayer(url, { board: three() }))))

describe("an issue opened from a list", () => {
	it("says its place, and goes on by button and by key; back is the list", async () => {
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(HtmlLocator.role("link", { name: "Third" }))
			yield* followed(3, "Third")
			assert.strictEqual(yield* at, "KIR-3")
			yield* page.expect(Locator.inside(steps, place("1 / 3"))).toExist()
			yield* page.expect(previous).toHaveAttribute("disabled", "")
			yield* page.click(next)
			yield* TestHost.settle
			assert.strictEqual(yield* at, "KIR-2")
			yield* page.expect(Locator.inside(steps, place("2 / 3"))).toExist()
			yield* page.press("j")
			yield* TestHost.settle
			assert.strictEqual(yield* at, "KIR-1")
			yield* page.expect(next).toHaveAttribute("disabled", "")
			yield* page.press("k")
			yield* TestHost.settle
			assert.strictEqual(yield* at, "KIR-2")
			yield* page.press("Escape")
			yield* TestHost.settle
			assert.strictEqual(yield* at, "Issues")
		}).pipe(Effect.scoped, Effect.provide(appLayer("/", { board: three() })), Effect.runPromise)
	}, 30_000)

	it("keeps its place over a reload, and another issue's address has none", async () => {
		kept.set(
			"kira:issue-walk",
			JSON.stringify({
				_tag: "Walk",
				at: 2,
				issues: [
					{ number: 3, title: "Third" },
					{ number: 2, title: "Second" },
				],
				more: false,
			}),
		)
		await Effect.runPromise(shows("/issue/KIR-2/second", true))
		await Effect.runPromise(shows("/issue/KIR-1/first", false))
	}, 30_000)

	it("opened from a board's card, goes on through the cards as they stand", async () => {
		await Effect.gen(function* () {
			const page = yield* opened
			yield* page.click(
				Locator.make("the card of Second", (root) =>
					Locator.elements(root).filter(
						(node) =>
							node.attrs?.["data-board-card"] !== undefined &&
							Locator.textOf(node).includes("Second"),
					),
				),
			)
			yield* followed(2, "Second")
			yield* page.expect(Locator.inside(steps, place("2 / 3"))).toExist()
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/?view=board", { board: three() })),
			Effect.runPromise,
		)
	}, 30_000)
})

describe("a walk", () => {
	const issues = [
		{ id: "a", number: 1, title: "One" },
		{ id: "b", number: 2, title: "Two" },
	]
	it("is none where the issue opened is not one of the list's", () => {
		assert.deepStrictEqual(walkFrom("z", ["a", "b"], issues, false), noWalk)
	})
	it("keeps the order shown, not the order read", () => {
		const place = walkPlace(walkFrom("b", ["b", "a"], issues, true), 2)
		assert.deepStrictEqual(place, {
			_tag: "InAList",
			place: 1,
			of: 2,
			more: true,
			previous: null,
			next: { number: 1, title: "One" },
		})
	})
})
