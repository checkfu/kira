import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, Layer, Schema } from "effect"
import { Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router } from "effect/ui"
import { TestMediaQueries } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { NARROW_QUERY } from "../src/Narrow.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { wholeApp } from "./wholeApp.ts"
import { BEA } from "./world.ts"

// SEEN on live: the project chip on an issue's row clicked, then a sentence typed. The letters ran
// as the list's keys, and S opened Status on that issue. A click on a chip opens its picker with
// the caret in the search, in the click's own update, as a field's key does (LettersAfterC). Played
// in the whole app: the menu's own focus, a frame or more later in the browser, never comes here.

/** Bea's board: one issue in a project, so its row has a project chip. */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.projects.create({ id: "p1", title: "Launch" }, person(BEA, 2), "k-p")
	board.issues.file(
		{ id: "issue_a", title: "Ship it", status: "todo", project: "p1" },
		person(BEA, 3),
		"k-a",
	)
	return board
}

/** The app's services as `entry.ts` gives them, over the board, with the list open. */
const appLayer = (board: ReturnType<typeof makeBoard>) =>
	servicesOver(
		Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
			Layer.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
			Layer.provideMerge(
				Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
			),
		),
	).pipe(
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/" })),
		Layer.provideMerge(TestMediaQueries.layer),
		Layer.provideMerge(TestHost.layer({ logSize: 100_000 })),
	)

/** A WebSocket that never opens: the live line is down, so the page asks the board instead. */
class ClosedSocket extends EventTarget {
	readonly readyState = 3
	send() {}
	close() {}
}

const Tagged = Schema.Struct({ _tag: Schema.String })
const tagOf = (message: unknown): string => (Schema.is(Tagged)(message) ? message._tag : "untagged")

/** A row's cell, by what it says of itself: "Project: Launch". */
const cell = (says: string) =>
	Locator.make(`the cell "${says}"`, (root) =>
		Locator.elements(root).filter(
			(node) => node.attrs?.["role"] === "gridcell" && Locator.textOf(node).includes(says),
		),
	)
/** A picker's search, by its name. */
const search = (name: string) =>
	Locator.make(`the search "${name}"`, (root) =>
		Locator.elements(root).filter(
			(node) => node.tag === "input" && node.attrs?.["aria-label"] === name,
		),
	)

describe("a click on a chip of an issue's row", () => {
	beforeEach(() => {
		vi.stubGlobal("location", new URL("http://localhost/"))
		vi.stubGlobal("WebSocket", ClosedSocket)
		vi.stubGlobal("window", new EventTarget())
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	for (const width of [500, 1440]) {
		for (const [chip, name] of [
			["Project: Launch", "Set project…"],
			["Status: Todo", "Set status…"],
		] as const) {
			it(`puts the caret in the picker, and no letter runs a key of the list (${chip}, ${width} wide)`, async () => {
				const { ran, focused } = await Effect.gen(function* () {
					yield* TestMediaQueries.set(NARROW_QUERY, width === 500)
					const page = yield* wholeApp
					yield* TestHost.settle
					const { log } = yield* TestHost.TestHost
					yield* page.click(cell(chip))
					const start = log.entries().length
					for (const letter of ["s", "c", "j", "x"]) {
						yield* page.press(letter)
						yield* Effect.exit(page.expectIgnored())
					}
					// what ran besides the search's own handling of its keys
					const ran = log
						.entries()
						.slice(start)
						.flatMap((entry) => (entry._tag === "Update" ? [tagOf(entry.message)] : []))
						.filter((tag) => tag !== "PressedInputKey")
					const focused =
						(yield* Effect.exit(page.expect(search(name)).toBeFocused()))._tag === "Success"
					return { ran, focused }
				}).pipe(Effect.scoped, Effect.provide(appLayer(seeded())), Effect.runPromise)
				assert.deepStrictEqual(ran, [])
				assert.isTrue(focused, "the search has focus from the click's own turn")
			}, 60_000)
		}
	}
})
