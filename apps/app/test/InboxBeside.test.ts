import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router } from "effect/ui"
import { HtmlLocator, TestHtmlHost, TestMediaQueries } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { NARROW_QUERY } from "../src/Narrow.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { wholeApp } from "./wholeApp.ts"
import { BEA } from "./world.ts"

// The inbox on a wide frame: its list is the side column, and the page beside it is the open
// notice's own record, by its address. The whole app is mounted, as the browser gets it.

/** What the shell reads of the browser as it mounts, as the EveryPageMounts tests give it. */
class ClosedSocket extends EventTarget {
	close() {}
	send() {}
}
beforeEach(() => {
	vi.stubGlobal("location", new URL("http://localhost/"))
	vi.stubGlobal("WebSocket", ClosedSocket)
	vi.stubGlobal("window", new EventTarget())
	vi.stubGlobal("navigator", { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh)" })
})
afterEach(() => {
	vi.unstubAllGlobals()
})

const ADA = "ada@example.com"
const MAX = `agent_${"d".repeat(32)}`

/** Ada gives Bea two issues, the second the newer, and names Bea in a channel before both. */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.people.invite(ADA, person(BEA, 2))
	board.people.join(ADA, "Ada", person(ADA, 3))
	board.channels.create({ id: "c1", title: "general" }, person(ADA, 4), "k-c1")
	board.messages.post(
		{ id: "m1", homeType: "channel", home: "c1", body: `@${BEA} can you look?` },
		person(ADA, 5),
		"m1",
	)
	board.issues.file({ id: "issue_a", title: "Ship it", assignee: BEA }, person(ADA, 6), "k-a")
	board.issues.file({ id: "issue_b", title: "Fix login", assignee: BEA }, person(ADA, 7), "k-b")
	return board
}

const layerAt = (at: string, board: ReturnType<typeof seeded>) =>
	servicesOver(
		Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
			Layer.provide(served(Effect.sync(() => handlers(board, PLAIN_HEADERS)))),
			Layer.provideMerge(
				Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
			),
		),
	).pipe(
		Layer.provide(
			Layer.succeed(FetchHttpClient.Fetch, async () => Response.json({ models: [], url: null })),
		),
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: at })),
		Layer.provideMerge(TestMediaQueries.layer),
		Layer.provideMerge(TestHtmlHost.layer()),
		Layer.provideMerge(TestHost.layer({ logSize: 100_000 })),
	)

/** The side column. On a wide frame it shows without being open, which the test host cannot tell. */
const column = Locator.attr("data-shell-region", "sidebar")
const rowOf = (name: RegExp) =>
	Locator.inside(column, HtmlLocator.role("link", { name, hidden: true }))
const page$ = HtmlLocator.role("main")
const noticeOf = (board: ReturnType<typeof seeded>, subject: string) =>
	board.notices.inbox(BEA).entries.find((entry) => entry.subject === subject)
const at = Effect.map(Effect.service(Router.Router), (router) => router.location().url)

describe("the inbox beside the record", () => {
	for (const away of [true, false]) {
		it(`restores Done from the toast ${away ? "outside Inbox" : "after returning to a different notice"}`, async () => {
			const board = seeded()
			const dismissed = noticeOf(board, "issue_a")
			const other = noticeOf(board, "issue_b")
			assert.isDefined(dismissed)
			assert.isDefined(other)
			if (!away) {
				board.notices.mark(dismissed.id, "read", person(BEA, 9))
			}
			const start = away ? "/inbox" : `/inbox/notice/${dismissed.id}`
			await Effect.gen(function* () {
				const app = yield* wholeApp
				const router = yield* Router.Router
				yield* TestHost.settle
				if (!away) {
					yield* app.expect(rowOf(/Ship it/u)).toHaveAttribute("aria-current", "page")
				}
				yield* app.click(HtmlLocator.role("button", { name: "Done: Ship it", hidden: true }))
				assert.isUndefined(noticeOf(board, "issue_a"))
				yield* router.push(AppRoute.Docs())
				yield* TestHost.settle
				yield* app.expect(rowOf(/Fix login/u)).toBeAbsent()
				if (!away) {
					yield* router.push(AppRoute.InboxNotice({ params: { notice: String(other.id) } }))
					yield* TestHost.settle
					yield* app.expect(rowOf(/Fix login/u)).toHaveAttribute("aria-current", "page")
				}
				const current = yield* at
				yield* app.click(HtmlLocator.role("button", { name: "Undo" }))
				yield* TestHost.settle
				assert.strictEqual(noticeOf(board, "issue_a")?.state, away ? "unread" : "read")
				assert.strictEqual(yield* at, current)
			}).pipe(Effect.scoped, Effect.provide(layerAt(start, board)), Effect.runPromise)
		})
	}

	it("lists the notices in the side column, and says how many are unread while none is open", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const app = yield* wholeApp
			yield* TestHost.settle
			yield* app.expect(rowOf(/Ship it/u)).toExist()
			yield* app
				.expect(Locator.inside(page$, HtmlLocator.role("link", { name: /Ship it/u })))
				.toBeAbsent()
			yield* app.expect(Locator.inside(page$, Locator.text("2 things waiting on you"))).toExist()
		}).pipe(Effect.scoped, Effect.provide(layerAt("/inbox", board)), Effect.runPromise)
	})

	it("shows the open issue's own page from its address, the list still beside it", async () => {
		const board = seeded()
		const open = noticeOf(board, "issue_a")
		await Effect.gen(function* () {
			const app = yield* wholeApp
			yield* TestHost.settle
			// the issue's page itself: its title is a field, as at its own address
			yield* app.expect(Locator.inside(page$, HtmlLocator.label("Title"))).toHaveValue("Ship it")
			yield* app.expect(rowOf(/Ship it/u)).toHaveAttribute("aria-current", "page")
			yield* app
				.expect(HtmlLocator.role("link", { name: "Open on its own" }))
				.toHaveAttribute("href", "/issue/KIR-1/ship-it")
		}).pipe(
			Effect.scoped,
			Effect.provide(layerAt(`/inbox/notice/${open?.id}`, board)),
			Effect.runPromise,
		)
	})

	it("Escape goes back to the list with none open, not to the notice walked from", async () => {
		const board = seeded()
		const open = noticeOf(board, "issue_b")
		const url = await Effect.gen(function* () {
			const app = yield* wholeApp
			yield* TestHost.settle
			// the list is oldest first: from the newest, the one before opens in its place
			yield* app.press("k")
			assert.strictEqual(yield* at, `/inbox/notice/${noticeOf(board, "issue_a")?.id}`)
			yield* app.press("Escape")
			return yield* at
		}).pipe(
			Effect.scoped,
			Effect.provide(layerAt(`/inbox/notice/${open?.id}`, board)),
			Effect.runPromise,
		)
		assert.strictEqual(url, "/inbox")
	})

	it("a command waiting for a yes is a row, unread until it is answered on its own page", async () => {
		const board = seeded()
		board.hosted.make({ id: MAX, name: "Max", emoji: "🦊", instructions: "" }, person(BEA, 8), null)
		board.approvals.ask(
			{
				id: "appr_1",
				bot: MAX,
				for: BEA,
				day: new Date().toISOString().slice(0, 10),
				why: "It takes a column off.",
				held: { command: "TableRemoveColumn", input: "{}", key: "k1" },
				shown: "Table: Leads\nTakes: the column Size",
			},
			Date.now(),
		)
		await Effect.gen(function* () {
			const app = yield* wholeApp
			yield* TestHost.settle
			const held = rowOf(/^Take the column Size in Leads/u)
			yield* app.expect(held).toHaveAttribute("href", "/inbox/approval/appr_1")
			yield* app.expect(held).toHaveAttribute("aria-current", "page")
			// open beside the list, it reads as its row does
			yield* app
				.expect(HtmlLocator.role("region", { name: "Approval: Take the column Size in Leads" }))
				.toExist()
			// nothing but its answer takes it away
			yield* app
				.expect(HtmlLocator.role("button", { name: /^Done: Max wants/u, hidden: true }))
				.toBeAbsent()
			// what is asked stands in full, with nothing to unfold
			yield* app
				.expect(Locator.inside(page$, Locator.text("It takes a column off.", { exact: false })))
				.toExist()
			yield* app.expect(HtmlLocator.role("button", { name: "Details" })).toBeAbsent()
			yield* app.click(Locator.inside(page$, HtmlLocator.role("button", { name: "Deny" })))
			yield* app.expect(Locator.inside(page$, Locator.text("Denied: nothing ran."))).toExist()
			yield* app.expect(held).toBeAbsent()
		}).pipe(
			Effect.scoped,
			Effect.provide(layerAt("/inbox/approval/appr_1", board)),
			Effect.runPromise,
		)
		assert.strictEqual(board.approvals.list(Date.now(), 1)[0]?.state, "denied")
	})

	it("says the inbox's empty words on the page, and one quiet line in the column, when nothing is listed", async () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		await Effect.gen(function* () {
			const app = yield* wholeApp
			yield* TestHost.settle
			yield* app.expect(Locator.inside(page$, Locator.text("Nothing is waiting on you"))).toExist()
			yield* app
				.expect(Locator.inside(column, Locator.text("Nothing is waiting on you")))
				.toBeAbsent()
			yield* app.expect(Locator.inside(column, Locator.text("Nothing waiting on you"))).toExist()
			yield* app.expect(Locator.inside(page$, Locator.text("Nothing waiting on you"))).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerAt("/inbox", board)), Effect.runPromise)
	})

	it("drops the column's line once a notice is listed", async () => {
		const board = seeded()
		await Effect.gen(function* () {
			const app = yield* wholeApp
			yield* TestHost.settle
			yield* app.expect(rowOf(/Ship it/u)).toExist()
			yield* app.expect(Locator.text("Nothing waiting on you")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerAt("/inbox", board)), Effect.runPromise)
	})

	it("says the empty words once on a phone, where the list is the page", async () => {
		const board = makeBoard(memory())
		board.people.join(BEA, "Bea", person(BEA, 1))
		await Effect.gen(function* () {
			yield* TestMediaQueries.set(NARROW_QUERY, true)
			const app = yield* wholeApp
			yield* TestHost.settle
			yield* app.expect(Locator.text("Nothing is waiting on you")).toExist()
			yield* app.expect(Locator.text("Nothing waiting on you")).toBeAbsent()
		}).pipe(Effect.scoped, Effect.provide(layerAt("/inbox", board)), Effect.runPromise)
	})
})
