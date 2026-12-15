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
// one before, by its buttons and by J and K. Opened any other way it stands in its project's issues,
// or in all of them.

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

/** What an issue opened at this address says of its place: nothing when `words` is null. */
const says = (url: string, words: string | null, board = three()) =>
	Effect.gen(function* () {
		const page = yield* opened
		yield* page.expect(HtmlLocator.label("Title")).toExist()
		yield* TestHost.settle
		yield* words === null
			? page.expect(steps).toBeAbsent()
			: page.expect(Locator.inside(steps, place(words))).toExist()
	}).pipe(Effect.scoped, Effect.provide(Layer.fresh(appLayer(url, { board }))))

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

	it("keeps its place over a reload, a walk kept before lists were too", async () => {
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
		await Effect.runPromise(says("/issue/KIR-2/second", "2 / 2"))
		// another issue's address was not opened from that list: it stands in all the issues
		await Effect.runPromise(says("/issue/KIR-1/first", "3 / 3"))
	}, 30_000)

	it("opened by its address stands in its project's issues, and goes on through them", async () => {
		const board = three()
		board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 9), "p")
		for (const id of ["i0", "i2"]) {
			board.issues.edit(id, "project", null, "p1", person(BEA, 10), `to-${id}`)
		}
		await Effect.gen(function* () {
			const page = yield* opened
			yield* TestHost.settle
			yield* page.expect(Locator.inside(steps, place("1 / 2"))).toExist()
			yield* page.press("j")
			yield* TestHost.settle
			assert.strictEqual(yield* at, "KIR-1")
			yield* page.expect(Locator.inside(steps, place("2 / 2"))).toExist()
			yield* page.expect(next).toHaveAttribute("disabled", "")
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/issue/KIR-3/third", { board })),
			Effect.runPromise,
		)
		// the one in no project stands in all of them; an archived one in none
		kept.clear()
		await Effect.runPromise(says("/issue/KIR-2/second", "2 / 3", board))
		board.issues.edit("i1", "archived", false, true, person(BEA, 11), "gone")
		await Effect.runPromise(says("/issue/KIR-2/second", null, board))
	}, 60_000)

	it("says the list's whole count, and goes on past the last one it had read", async () => {
		const board = three()
		for (let n = 3; n < 105; n++) {
			board.issues.file(
				{ id: `i${n}`, title: `More ${n}`, status: "todo" },
				person(BEA, n + 2),
				`k${n}`,
			)
		}
		// as the list keeps it: its first hundred, newest first, standing at the last of them
		const list = { filter: {}, order: "board" as const }
		const hundred = board.issues.list(list.filter, { order: list.order, take: 100 }).entries
		kept.set(
			"kira:issue-walk",
			JSON.stringify({
				_tag: "Walk",
				at: 6,
				issues: hundred.map(({ number, title }) => ({ number, title })),
				more: true,
				list,
			}),
		)
		await Effect.gen(function* () {
			const page = yield* opened
			yield* TestHost.settle
			yield* page.expect(Locator.inside(steps, place("100 / 105"))).toExist()
			for (const [key, words] of [
				["j", "101 / 105"],
				["j", "102 / 105"],
				["k", "101 / 105"],
				["k", "100 / 105"],
				["k", "99 / 105"],
			] as const) {
				yield* page.press(key)
				yield* TestHost.settle
				yield* page.expect(Locator.inside(steps, place(words))).toExist()
			}
			assert.strictEqual(yield* at, "KIR-7")
		}).pipe(
			Effect.scoped,
			Effect.provide(appLayer("/issue/KIR-6/more-5", { board })),
			Effect.runPromise,
		)
	}, 60_000)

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
		assert.deepStrictEqual(walkFrom("z", ["a", "b"], issues, { more: false }), noWalk)
	})
	it("keeps the order shown, not the order read", () => {
		const walk = walkFrom("b", ["b", "a"], issues, { more: true })
		const at2 = walkPlace(walk, 2, undefined, undefined)
		assert(at2._tag === "InAList")
		assert.deepStrictEqual(
			[at2.place, at2.of, at2.more, at2.previous, at2.next?.to.number],
			[1, 2, true, null, 1],
		)
	})
	it("goes on from an issue an edit took out of its list, the count then without it", () => {
		const list = { filter: { statuses: ["todo" as const] }, order: "board" as const }
		const walk = walkFrom("b", ["b", "a"], issues, { more: false, of: 2, list })
		const gone = walkPlace(walk, 2, list, { place: null, of: 1, near: [] })
		assert(gone._tag === "InAList")
		assert.deepStrictEqual([gone.place, gone.of, gone.next?.to.number], [1, 1, 1])
	})
	it("has no place where the board can't say one", () => {
		const list = { filter: {}, order: "board" as const }
		assert.deepStrictEqual(walkPlace(noWalk, 2, list, undefined), { _tag: "OnItsOwn" })
	})
})
