import { Api } from "@kira/board/Api"
import { ACTOR_HEADER, handlers, PLAIN_HEADERS, served } from "@kira/board/Handlers"
import { Effect, Layer } from "effect"
import { FetchHttpClient, Headers } from "effect/http"
import { RpcClient, RpcTest } from "effect/rpc"
import { TestClock } from "effect/testing"
import { Router } from "effect/ui"
import { HtmlLocator, TestHtmlHost } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { afterEach, assert, beforeEach, describe, it, vi } from "vitest"
import { KiraClient } from "../src/kira/Client.ts"
import { AppRoute } from "../src/routes.ts"
import { servicesOver } from "../src/services.ts"
import { BackOr, FollowLink } from "../src/ui/uicontext/components/app/FollowLink.ts"
import { BEA } from "./world.ts"
import type { Board } from "./boardApp.ts"
import { appLayer, opened, seeded, serverOver, standInBrowser } from "./boardApp.ts"

// SEEN by the tester: New automation's plain-words box came back filled with words an automation
// was already drafted from. The words are kept in the tab while they are not asked of a bot; once
// a bot is asked and the automation is made from them, they are let go, so the next New automation
// opens empty. An ask refused keeps them, to ask again.

/** This tab's session storage, as a browser keeps it: what moving between pages leaves in place. */
const kept = new Map<string, string>()
const sessionStorageHere = {
	getItem: (key: string) => kept.get(key) ?? null,
	setItem: (key: string, value: string) => {
		kept.set(key, value)
	},
	removeItem: (key: string) => {
		kept.delete(key)
	},
	clear: () => {
		kept.clear()
	},
	key: (index: number) => [...kept.keys()][index] ?? null,
	get length() {
		return kept.size
	},
}

beforeEach(() => {
	standInBrowser()
	kept.clear()
	vi.stubGlobal("sessionStorage", sessionStorageHere)
})
afterEach(() => {
	vi.unstubAllGlobals()
})

/** The whole app over a board whose workspace has an agents' host: a bot's chat is started. */
const hostedApp = (at: string, board: Board) =>
	servicesOver(
		Layer.effect(KiraClient, RpcTest.makeClient(Api)).pipe(
			Layer.provide(
				served(Effect.sync(() => handlers(board, PLAIN_HEADERS, undefined, undefined, true))),
			),
			Layer.provideMerge(
				Layer.succeed(RpcClient.CurrentHeaders, Headers.fromInput({ [ACTOR_HEADER]: BEA })),
			),
		),
	).pipe(
		Layer.provide(Layer.succeed(FetchHttpClient.Fetch, serverOver(board))),
		Layer.provideMerge(FollowLink.layer),
		Layer.provideMerge(BackOr.layer),
		Layer.provideMerge(Router.memory({ routes: AppRoute, url: at })),
		Layer.provideMerge(TestHtmlHost.layer()),
		Layer.provideMerge(TestHost.layer({ logSize: 100_000 })),
	)

/** Longer than words rest before they are kept (KeptDraft). */
const rested = Effect.andThen(TestClock.adjust("400 millis"), TestHost.settle)

const WORDS = "post yesterday's new issues at 9."
const box = HtmlLocator.label("Write it in plain words")
const draftIt = HtmlLocator.role("button", { name: "Draft it with Max" })
/** The plain-words draft of a new automation, kept for Bea. */
const KEPT_AT = `composer-draft:${BEA}:unsaved:plain-words:new`

describe("New automation's plain words", () => {
	it("are let go once an automation is drafted from them: the next New automation opens empty", async () => {
		const board = seeded()
		const before = board.automations.list().length
		const at = await Effect.gen(function* () {
			const page = yield* opened
			const router = yield* Router.Router
			yield* page.type(box, WORDS)
			// kept once the typing rests
			yield* rested
			assert.isTrue(kept.has(KEPT_AT), "typed and not asked: kept for a reload")
			yield* page.click(draftIt)
			yield* TestHost.settle
			const landed = router.location().url
			assert.isFalse(kept.has(KEPT_AT), "drafted from: let go")
			yield* router.push(AppRoute.AutomationNew())
			yield* TestHost.settle
			yield* rested
			yield* page.expect(box).toHaveValue("")
			return landed
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(hostedApp("/automations/new", board), TestClock.layer())),
			Effect.runPromise,
		)
		// made, and opened on its page, where the bot is at work on it
		assert.lengthOf(board.automations.list(), before + 1)
		assert.match(at, /^\/automation\/[^?]+\?drafting=/u)
	})

	it("are kept when the ask is refused: still there after leaving and coming back", async () => {
		// no agents' host here: the board refuses to start the bot's chat
		await Effect.gen(function* () {
			const page = yield* opened
			const router = yield* Router.Router
			yield* page.type(box, WORDS)
			yield* page.click(draftIt)
			yield* TestHost.settle
			yield* rested
			yield* page.expect(box).toHaveValue(WORDS)
			assert.isTrue(kept.has(KEPT_AT), "asked of nobody: still kept")
			yield* router.push(AppRoute.Automations())
			yield* TestHost.settle
			yield* router.push(AppRoute.AutomationNew())
			yield* TestHost.settle
			yield* page.expect(box).toHaveValue(WORDS)
		}).pipe(
			Effect.scoped,
			Effect.provide(Layer.merge(appLayer("/automations/new"), TestClock.layer())),
			Effect.runPromise,
		)
	})
})
