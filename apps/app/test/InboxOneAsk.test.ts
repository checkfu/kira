import { Api } from "@kira/board/Api"
import { waitingIn } from "@kira/board/ApprovalGroups"
import { makeBoard } from "@kira/board/Board"
import { answering, makeDoor } from "@kira/board/Door"
import type { DoorCall } from "@kira/board/Door"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Effect, Layer } from "effect"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router } from "effect/ui"
import { HtmlLocator, TestHtmlHost, TestMediaQueries } from "effect/ui/html/testing"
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

// SEEN by the owner: 14 rows of the inbox in a run said the same, cut off before what was asked.
// They were one thing: 88 issues to file, sent a few to a call. They are one row now, with one
// answer for all of them, at a phone's width and at a desk's.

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

const CLAUDE = `agent_${"c".repeat(32)}`

/** 88 issues asked for in 14 calls, one of them for somebody who isn't here; and one thing beside. */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.projects.create({ id: "p1", title: "Alpha Launch" }, person(BEA, 2), "p1")
	board.bots.connect(CLAUDE, "Claude", person(BEA, 1))
	const door = makeDoor(board, true)
	let ids = 0
	const call: DoorCall = {
		actor: { by: CLAUDE, kind: "agent", for: BEA, door: "mcp", at: Date.now() },
		link: (path) => `https://app.example${path}`,
		newId: (type) => `${type}_${(ids += 1)}`,
	}
	for (let n = 1; n <= 20; n += 1) {
		door.act({ command: "IssueFile", input: { title: `Before ${n}` }, key: `f${n}` }, call)
	}
	for (let batch = 0; batch < 14; batch += 1) {
		const commands = Array.from({ length: batch === 13 ? 10 : 6 }, (_, at) => ({
			command: "IssueFile" as const,
			input: {
				title: `Issue ${batch + 1}.${at + 1}`,
				project: "Alpha Launch",
				...(batch === 13 && at === 9 ? { assignee: "nobody@example.com" } : {}),
			},
			key: `b${batch}_${at}`,
		}))
		answering(() => door.actMany({ commands }, call))
	}
	answering(() => door.act({ command: "IssueArchive", input: { issue: "KIR-1" }, key: "x" }, call))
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

const rows = HtmlLocator.role("link", { name: /^(File|Archive) .* needs you/iu, hidden: true })
const together = HtmlLocator.role("link", {
	name: /^File 88 issues in Alpha Launch/u,
	hidden: true,
})
const press = (name: string) => HtmlLocator.role("button", { name })
const open = (board: ReturnType<typeof seeded>) => board.approvals.open(Date.now())
/** The address of the 14 read as one: the test's browser follows no link, so the app opens there. */
const groupAt = (board: ReturnType<typeof seeded>) =>
	`/inbox/all/approval/${waitingIn(open(board))[0]?.id}`

for (const width of [390, 1440]) {
	describe(`88 issues asked for in 14 calls, ${width} wide`, () => {
		const sized = TestMediaQueries.set(NARROW_QUERY, width === 390)

		it("are one row that begins with what is asked, then who; the rest stays apart", async () => {
			const board = seeded()
			assert.lengthOf(open(board), 15)
			await Effect.gen(function* () {
				yield* sized
				const app = yield* wholeApp
				yield* TestHost.settle
				yield* app.expect(rows).toHaveCount(2)
				yield* app.expect(together).toHaveCount(1)
				yield* app
					.expect(Locator.text("Asked by Bea via Claude, in 14 requests", { exact: false }))
					.toExist()
			}).pipe(Effect.scoped, Effect.provide(layerAt("/inbox", board)), Effect.runPromise)
		})

		it("open with every issue in a line, and one Approve all, which says what came of it", async () => {
			const board = seeded()
			const at = groupAt(board)
			await Effect.gen(function* () {
				yield* sized
				const app = yield* wholeApp
				yield* TestHost.settle
				yield* app.expect(together).toHaveAttribute("href", at)
				yield* app.expect(together).toHaveAttribute("aria-current", "page")
				yield* app.expect(Locator.text("Issue 14.10", { exact: false })).toExist()
				yield* app.expect(press("Approve")).toHaveCount(14)
				yield* app.click(press("Approve all"))
				yield* TestHost.settle
				yield* app.expect(Locator.text("87 filed, 1 refused", { exact: false })).toExist()
				yield* app.expect(together).toBeAbsent()
				yield* app.expect(press("Approve all")).toBeAbsent()
			}).pipe(Effect.scoped, Effect.provide(layerAt(at, board)), Effect.runPromise)
			// the one that has nothing to do with them still waits
			assert.deepStrictEqual(
				open(board).map((each) => each.command),
				["IssueArchive"],
			)
			const answered = board.approvals.list(Date.now(), 50).filter((each) => each.state === "used")
			assert.lengthOf(answered, 14)
			assert.isTrue(answered.every((each) => each.answeredBy === BEA))
		})

		it("can each be answered alone, and the others denied together after", async () => {
			const board = seeded()
			const at = groupAt(board)
			await Effect.gen(function* () {
				yield* sized
				const app = yield* wholeApp
				yield* TestHost.settle
				yield* app.expect(together).toHaveAttribute("href", at)
				yield* app.expect(together).toHaveAttribute("aria-current", "page")
				const first = HtmlLocator.role("region", { name: /^Approval: File 6 issues: Issue 1\.1/u })
				yield* app.click(Locator.inside(first, press("Approve")))
				yield* TestHost.settle
				assert.lengthOf(open(board), 14)
				// the page stays on those left
				yield* app
					.expect(HtmlLocator.role("region", { name: "File 82 issues in Alpha Launch" }))
					.toExist()
				yield* app.click(press("Deny all"))
				yield* TestHost.settle
				yield* app.expect(Locator.text("82 denied.")).toExist()
				assert.lengthOf(open(board), 1)
			}).pipe(Effect.scoped, Effect.provide(layerAt(at, board)), Effect.runPromise)
		})
	})
}
