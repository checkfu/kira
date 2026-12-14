import { Api } from "@kira/board/Api"
import { makeBoard } from "@kira/board/Board"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS } from "@kira/board/Handlers"
import { person } from "@kira/board/Values"
import { Deferred, Effect, Layer } from "effect"
import { Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { Router } from "effect/ui"
import { HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { memory } from "../../../packages/board/test/sqlite.ts"
import { app } from "../src/app.ts"
import { KiraClient } from "../src/kira/Client.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { closed } from "../src/ui/uicontext/components/app/closed.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { BEA } from "./world.ts"

// SEEN by a tester on live: opening a bot's unread row in the Inbox ("Rex · 6 new") and coming
// back left it unread. The row opens the bot's chat, another page, so the inbox is gone the
// moment it is followed; its read mark went with it. Played in the whole app, as the browser
// has it, because the fault is in the leaving.

const BOT = `agent_${"b".repeat(32)}`
const CHAT = `chat_${"c".repeat(32)}`

/** Bea's board: her bot Rex, one chat with it, and what Rex told her on its own there. */
const seeded = () => {
	const board = makeBoard(memory())
	board.people.join(BEA, "Bea", person(BEA, 1))
	board.hosted.make({ id: BOT, name: "Rex", emoji: "🦖", instructions: "" }, person(BEA, 2), null)
	board.hosted.made(BOT, { agent: "host-agent", vault: "host-vault", keyDigest: "d1" }, 3)
	board.hosted.startChat({ id: CHAT, bot: BOT, text: "Find a slot" }, person(BEA, 4))
	board.notices.fromBot(
		{ person: BEA, bot: BOT, chat: CHAT, said: "Tuesday at 10 is free.", key: "k-told" },
		5,
	)
	return board
}

/**
 * The board over the RPC protocol in memory, reached as Bea: the one edge replaced. A read mark
 * is answered only once `open` is: on the network the answer comes after the click is followed.
 */
const clientOver = (board: ReturnType<typeof makeBoard>, open: Deferred.Deferred<void>) =>
	Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
		Layer.provide(
			Api.toLayer(
				Effect.sync(() => {
					const answers = handlers(board, PLAIN_HEADERS)
					return {
						...answers,
						NoticeMark: (...args: Parameters<typeof answers.NoticeMark>) =>
							Effect.andThen(Deferred.await(open), answers.NoticeMark(...args)),
					}
				}),
			),
		),
		Layer.provideMerge(
			Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
		),
	)

/** The app's services as `entry.ts` gives them, over the board, opened on the inbox. */
const appLayer = (board: ReturnType<typeof makeBoard>, open: Deferred.Deferred<void>) =>
	servicesOver(clientOver(board, open)).pipe(
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: "/inbox" })),
		Layer.provideMerge(TestHost.layer()),
	)

/** A WebSocket that never opens: the live line is down, so the page asks the board instead. */
class ClosedSocket extends EventTarget {
	readonly readyState = 3
	send() {}
	close() {}
}

/** The inbox row of Rex's notice: the link that opens its chat. */
const rexRow = Locator.make("Rex's inbox row", (root) =>
	Locator.elements(root).filter(
		(node) => node.tag === "a" && node.attrs?.["href"] === `/bots/chats/${CHAT}`,
	),
)

describe("a bot's inbox row", () => {
	beforeEach(() => {
		vi.stubGlobal("location", new URL("http://localhost/"))
		vi.stubGlobal("WebSocket", ClosedSocket)
		vi.stubGlobal("window", new EventTarget())
	})
	afterEach(() => {
		vi.unstubAllGlobals()
	})

	it("is read once opened, though it opens another page", async () => {
		const board = seeded()
		const open = Deferred.makeUnsafe<void>()
		const { went, label } = await Effect.gen(function* () {
			const props = yield* Router.props(AppRoute)
			const page = yield* closed(HtmlPlay.make(app.App, props))
			yield* TestHost.settle
			const router = yield* Router.Router
			// a click on a link: the row hears it, then the browser follows it, in the one event
			yield* page.click(rexRow)
			yield* router.navigate(`/bots/chats/${CHAT}`)
			yield* TestHost.settle
			// the board answers the mark only now, with the chat's page showing
			yield* Deferred.succeed(open, undefined)
			yield* TestHost.settle
			const went = router.location().url
			// back in the inbox, the row reads as read: the inbox was read again once the mark landed
			yield* router.navigate("/inbox")
			yield* TestHost.settle
			const label = page.root.get(rexRow).attrs?.["aria-label"] ?? ""
			return { went, label }
		}).pipe(Effect.scoped, Effect.provide(appLayer(board, open)), Effect.runPromise)
		// it did leave the inbox for the chat
		assert.strictEqual(went, `/bots/chats/${CHAT}`)
		assert.deepStrictEqual(
			board.notices.inbox(BEA).entries.map((entry) => entry.state),
			["read"],
		)
		assert.include(label, "Rex")
		assert.notInclude(label, "Unread")
	})
})
